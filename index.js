require("dotenv").config();
const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;

const CLIENT_ID = process.env.CLIENT_ID;
const CLIENT_SECRET = process.env.CLIENT_SECRET;
const REDIRECT_URI = process.env.REDIRECT_URI;

app.get("/", (req, res) => {
    const url = "https://discord.com/oauth2/authorize"
        + "?client_id=" + CLIENT_ID
        + "&response_type=code"
        + "&redirect_uri=" + encodeURIComponent(REDIRECT_URI)
        + "&scope=identify";
    res.send(`<!doctype html><html><body style="font:16px system-ui;padding:40px;text-align:center">
        <h1>OAuth2 test</h1>
        <a href="${url}" style="display:inline-block;background:#5865f2;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;margin-top:20px">Login with Discord</a>
    </body></html>`);
});

app.get("/callback", async (req, res) => {
    const code = req.query.code;
    if (!code) return res.status(400).send("no code");

    const body = new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI
    });

    const tokenResp = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body
    });
    const token = await tokenResp.json();

    if (!token.access_token) {
        return res.status(500).json({ error: "exchange failed", token });
    }

    const userResp = await fetch("https://discord.com/api/users/@me", {
        headers: { Authorization: "Bearer " + token.access_token }
    });
    const user = await userResp.json();

    res.json({
        success: true,
        user,
        access_token: token.access_token,
        refresh_token: token.refresh_token,
        scopes: token.scope
    });
});

app.listen(PORT, () => console.log("listening on " + PORT));