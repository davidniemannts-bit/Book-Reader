const express = require("express");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const app = express();
const PORT = Number(process.env.PORT || 8080);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSLMODE === "require" ? { rejectUnauthorized: false } : undefined,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
const sessions = new Map();
const loginAttempts = new Map();

app.disable("x-powered-by");
app.use(express.json({ limit: "256kb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

async function initDb() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL fehlt");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT 'Eigener Eintrag',
      category TEXT NOT NULL DEFAULT 'Sonstiges',
      age TEXT NOT NULL DEFAULT 'Für alle',
      emoji TEXT NOT NULL DEFAULT '📘',
      color TEXT NOT NULL DEFAULT 'purple',
      description TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'Eigener Text',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      reviewed_at TIMESTAMPTZ
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS books_status_created_idx ON books(status, created_at DESC)");
}

function requireAdmin(req, res, next) {
  const token = req.cookies?.br_admin || req.get("x-admin-token");
  const expires = token && sessions.get(token);
  if (!expires || expires < Date.now()) {
    if (token) sessions.delete(token);
    return res.status(401).json({ error: "Bitte zuerst als Admin anmelden." });
  }
  next();
}
app.use((req, res, next) => {
  const raw = req.headers.cookie || "";
  const match = raw.match(/(?:^|;\\s*)br_admin=([^;]+)/);
  req.cookies = { br_admin: match ? decodeURIComponent(match[1]) : "" };
  next();
});

app.get("/api/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ ok: true }); }
  catch { res.status(503).json({ ok: false, error: "Datenbank noch nicht erreichbar." }); }
});

app.get("/api/books", async (_req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id,title,author,category,age,emoji,color,description,content AS text,source FROM books WHERE status='approved' ORDER BY created_at DESC"
    );
    res.json(rows);
  } catch (e) { console.error("GET books:", e.message); res.status(503).json({ error: "Bücher konnten nicht geladen werden." }); }
});

app.post("/api/books", async (req, res) => {
  const b = req.body || {};
  const title = String(b.title || "").trim();
  const content = String(b.text || b.content || "").trim();
  if (!title || !content) return res.status(400).json({ error: "Titel und Buchtext sind erforderlich." });
  if (title.length > 120 || content.length > 100000) return res.status(413).json({ error: "Titel oder Text ist zu lang." });
  const id = "community-" + crypto.randomUUID();
  try {
    await pool.query(
      "INSERT INTO books(id,title,author,category,age,emoji,color,description,content,source,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending')",
      [id,title,String(b.author||"Community").slice(0,100),String(b.category||"Sonstiges").slice(0,40),String(b.age||"Für alle").slice(0,20),String(b.emoji||"📘").slice(0,8),String(b.color||"purple").slice(0,20),String(b.description||"").slice(0,300),content,String(b.source||"Von der Community eingereicht").slice(0,200)]
    );
    res.status(201).json({ ok: true, id, status: "pending", message: "Eingereicht! Das Buch wird nach Prüfung veröffentlicht." });
  } catch (e) { console.error("POST books:", e.message); res.status(503).json({ error: "Einreichung gerade nicht möglich." }); }
});

app.post("/api/admin/login", (req, res) => {
  const ip = req.ip || "unknown";
  const state = loginAttempts.get(ip) || { count: 0, until: 0 };
  if (state.until > Date.now()) return res.status(429).json({ error: "Zu viele Versuche. Bitte später erneut versuchen." });
  const supplied = Buffer.from(String(req.body?.password || ""));
  const expected = Buffer.from(ADMIN_PASSWORD);
  const valid = ADMIN_PASSWORD.length >= 16 && supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  if (!valid) {
    state.count += 1;
    if (state.count >= 6) { state.count = 0; state.until = Date.now() + 10 * 60 * 1000; }
    loginAttempts.set(ip, state);
    return res.status(401).json({ error: "Passwort ist nicht korrekt." });
  }
  loginAttempts.delete(ip);
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, Date.now() + 8 * 60 * 60 * 1000);
  res.setHeader("Set-Cookie", "br_admin=" + token + "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800");
  res.json({ ok: true });
});

app.post("/api/admin/logout", requireAdmin, (req, res) => {
  sessions.delete(req.cookies.br_admin);
  res.setHeader("Set-Cookie", "br_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0");
  res.json({ ok: true });
});

app.get("/api/admin/books", requireAdmin, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id,title,author,category,age,emoji,description,content AS text,source,status,created_at FROM books ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, created_at DESC"
    );
    res.json(rows);
  } catch (e) { console.error("Admin books:", e.message); res.status(503).json({ error: "Moderation gerade nicht verfügbar." }); }
});

app.patch("/api/admin/books/:id", requireAdmin, async (req, res) => {
  const status = req.body?.status;
  if (!["approved", "rejected"].includes(status)) return res.status(400).json({ error: "Ungültiger Status." });
  try {
    const result = await pool.query("UPDATE books SET status=$1, reviewed_at=NOW() WHERE id=$2 RETURNING id,status", [status, req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: "Buch nicht gefunden." });
    res.json({ ok: true, ...result.rows[0] });
  } catch (e) { console.error("Review book:", e.message); res.status(503).json({ error: "Änderung fehlgeschlagen." }); }
});

app.delete("/api/admin/books/:id", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query("DELETE FROM books WHERE id=$1", [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: "Buch nicht gefunden." });
    res.json({ ok: true });
  } catch (e) { console.error("Delete book:", e.message); res.status(503).json({ error: "Löschen fehlgeschlagen." }); }
});

app.use(express.static(path.join(__dirname), { extensions: ["html"] }));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.use((err, _req, res, _next) => {
  console.error("Server error:", err.message);
  res.status(500).json({ error: "Interner Serverfehler." });
});

initDb().then(() => {
  app.listen(PORT, "0.0.0.0", () => console.log("Book Reader läuft auf Port " + PORT));
}).catch(err => {
  console.error("Datenbankstart fehlgeschlagen:", err.message);
  process.exit(1);
});

process.on("SIGTERM", async () => { await pool.end(); process.exit(0); });
