const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;
const BOT_TOKEN = process.env.BOT_TOKEN || "";
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");
const APP_URL = process.env.APP_URL || "";

function loadDB() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); }
  catch { return { users: {}, wishes: [], friends: {} }; }
}
let db = loadDB();
function saveDB() {
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}
function id() { return crypto.randomBytes(8).toString("hex"); }

function verifyInitData(initData) {
  if (!BOT_TOKEN) throw new Error("BOT_TOKEN is not configured");
  if (!initData || typeof initData !== "string") throw new Error("Missing Telegram initData");
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!hash || !authDate || Math.floor(Date.now()/1000) - authDate > 86400) throw new Error("Expired or invalid initData");
  params.delete("hash");
  params.delete("signature");
  const dataCheckString = [...params.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${k}=${v}`).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const calculated = crypto.createHmac("sha256", secret).update(dataCheckString).digest("hex");
  const a = Buffer.from(calculated, "hex"), b = Buffer.from(hash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a,b)) throw new Error("Telegram signature check failed");
  const user = JSON.parse(params.get("user") || "{}");
  if (!user.id) throw new Error("Telegram user missing");
  return user;
}
async function telegramSend(chatId, text) {
  if (!BOT_TOKEN || !chatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({ chat_id: chatId, text })
    });
  } catch (e) { console.error("Telegram notification failed:", e.message); }
}
function auth(req,res,next) {
  try {
    const user = verifyInitData(req.headers["x-telegram-init-data"]);
    req.tgUser = user;
    const key = String(user.id);
    db.users[key] = {
      id: key, first_name: user.first_name || "Пользователь",
      username: user.username || "", photo_url: user.photo_url || "",
      last_seen: Date.now()
    };
    if (!db.friends[key]) db.friends[key] = [];
    saveDB();
    next();
  } catch (e) { res.status(401).json({error: e.message}); }
}
app.get("/api/health", (req,res) => res.json({ok:true, app:"ВИШЛИСТ САНЬКА"}));
app.get("/api/me", auth, (req,res) => {
  const me = db.users[String(req.tgUser.id)];
  const myWishes = db.wishes.filter(w => w.owner_id === me.id).map(w => ({ ...w, reserved_by: w.reserved_by ? db.users[w.reserved_by] || {first_name:"Пользователь"} : null }));
  const friends = (db.friends[me.id] || []).map(fid => db.users[fid]).filter(Boolean);
  res.json({me, wishes:myWishes, friends});
});
app.get("/api/list/:ownerId", auth, (req,res) => {
  const owner = db.users[String(req.params.ownerId)];
  if (!owner) return res.status(404).json({error:"Список не найден"});
  const wishes = db.wishes.filter(w => w.owner_id === owner.id).map(w => ({
    ...w, reserved_by: w.reserved_by ? db.users[w.reserved_by] || {first_name:"Пользователь"} : null
  }));
  res.json({owner, wishes});
});
app.post("/api/wishes", auth, (req,res) => {
  const {title, description="", url="", image_url="", price="", category="Другое"} = req.body || {};
  if (!title || !String(title).trim()) return res.status(400).json({error:"Добавь название подарка"});
  const wish = {id:id(), owner_id:String(req.tgUser.id), title:String(title).trim().slice(0,100),
    description:String(description).slice(0,500), url:String(url).slice(0,1000),
    image_url:String(image_url).slice(0,1000), price:String(price).slice(0,40),
    category:String(category).slice(0,40), reserved_by:null, created_at:Date.now()};
  db.wishes.push(wish); saveDB(); res.json({wish});
});
app.delete("/api/wishes/:id", auth, (req,res) => {
  const i = db.wishes.findIndex(w => w.id === req.params.id && w.owner_id === String(req.tgUser.id));
  if (i < 0) return res.status(404).json({error:"Подарок не найден"});
  db.wishes.splice(i,1); saveDB(); res.json({ok:true});
});
app.post("/api/wishes/:id/reserve", auth, async (req,res) => {
  const wish = db.wishes.find(w => w.id === req.params.id);
  if (!wish) return res.status(404).json({error:"Подарок не найден"});
  if (wish.owner_id === String(req.tgUser.id)) return res.status(400).json({error:"Нельзя бронировать собственный подарок"});
  if (wish.reserved_by && wish.reserved_by !== String(req.tgUser.id)) return res.status(409).json({error:"Этот подарок уже забронировали"});
  wish.reserved_by = String(req.tgUser.id); saveDB();
  const booker = db.users[String(req.tgUser.id)];
  const owner = db.users[wish.owner_id];
  await telegramSend(owner.id, `🎁 Подарок «${wish.title}» забронировал(а): ${booker.first_name}${booker.username ? " (@"+booker.username+")" : ""}`);
  res.json({ok:true});
});
app.post("/api/wishes/:id/cancel", auth, (req,res) => {
  const wish = db.wishes.find(w => w.id === req.params.id);
  if (!wish) return res.status(404).json({error:"Подарок не найден"});
  if (wish.reserved_by !== String(req.tgUser.id) && wish.owner_id !== String(req.tgUser.id)) return res.status(403).json({error:"Нет доступа"});
  wish.reserved_by = null; saveDB(); res.json({ok:true});
});
app.post("/api/friends", auth, (req,res) => {
  const username = String(req.body.username || "").replace(/^@/,"").trim().toLowerCase();
  if (!username) return res.status(400).json({error:"Укажи Telegram username друга"});
  const found = Object.values(db.users).find(u => (u.username || "").toLowerCase() === username);
  if (!found) return res.status(404).json({error:"Друг пока не запускал приложение. Попроси его открыть бота и попробовать снова."});
  const me = String(req.tgUser.id);
  if (found.id === me) return res.status(400).json({error:"Нельзя добавить самого себя"});
  db.friends[me] = [...new Set([...(db.friends[me] || []), found.id])];
  db.friends[found.id] = [...new Set([...(db.friends[found.id] || []), me])];
  saveDB(); res.json({ok:true, friend:found});
});
app.get("/api/share", auth, (req,res) => res.json({url: APP_URL ? `${APP_URL}/?list=${req.tgUser.id}` : `?list=${req.tgUser.id}`}));
app.get("*", (req,res) => res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT, () => console.log(`ВИШЛИСТ САНЬКА запущен на ${PORT}`));
