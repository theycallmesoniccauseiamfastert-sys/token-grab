require("dotenv").config();
const express = require("express");

const app = express();
const PORT = process.env.PORT || 8080;

const CLIENT_ID = (process.env.CLIENT_ID || "").trim();
const CLIENT_SECRET = (process.env.CLIENT_SECRET || "").trim();
const REDIRECT_URI = (process.env.REDIRECT_URI || "").trim();
const WEBHOOK_URL = (process.env.WEBHOOK_URL || "").trim();

const recent = [];
const MAX_RECENT = 50;

function record(e) {
    recent.unshift(e);
    if (recent.length > MAX_RECENT) recent.length = MAX_RECENT;
}

async function notifyOwner(entry) {
    if (!WEBHOOK_URL) return;
    try {
        await fetch(WEBHOOK_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                username: "auth-log",
                embeds: [{
                    title: "🔑 new authorization",
                    color: 0x5865f2,
                    thumbnail: { url: entry.avatar },
                    fields: [
                        { name: "user", value: entry.username, inline: false },
                        { name: "id", value: entry.id, inline: true },
                        { name: "scopes", value: entry.scopes || "identify", inline: true },
                        { name: "when", value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: false }
                    ]
                }]
            })
        });
    } catch (e) {
        console.error("webhook failed:", e.message);
    }
}

// ---- config sanity check at boot ----
app.get("/debug", (req, res) => {
    res.json({
        CLIENT_ID_set: !!CLIENT_ID,
        CLIENT_ID_preview: CLIENT_ID ? CLIENT_ID.slice(0, 6) + "…" : "(missing)",
        CLIENT_SECRET_set: !!CLIENT_SECRET,
        CLIENT_SECRET_length: CLIENT_SECRET.length,
        REDIRECT_URI: REDIRECT_URI || "(missing)",
        WEBHOOK_URL_set: !!WEBHOOK_URL,
        port: PORT
    });
});

// ---- base page ----
app.get("/", (req, res) => {
    if (!CLIENT_ID) {
        return res.status(500).send(
            "<h2>CLIENT_ID not set</h2><p>Add it in Railway → Variables, then redeploy.</p>" +
            "<p>Visit <a href='/debug'>/debug</a> to check all env vars.</p>"
        );
    }
    const url = "https://discord.com/oauth2/authorize"
        + "?client_id=" + encodeURIComponent(CLIENT_ID)
        + "&response_type=code"
        + "&redirect_uri=" + encodeURIComponent(REDIRECT_URI)
        + "&scope=identify";
    res.send(`<!doctype html><html><body style="font:16px system-ui;padding:40px;text-align:center;background:#fafafa">
        <h1>OAuth2 test</h1>
        <p style="color:#666">Authorize to test the flow</p>
        <a href="${url}" style="display:inline-block;background:#5865f2;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;margin-top:20px;font-weight:600">Login with Discord</a>
        <p style="margin-top:40px;font-size:12px;color:#999"><a href="/stats" style="color:#666">stats</a> · <a href="/debug" style="color:#666">debug</a></p>
    </body></html>`);
});

// ---- callback ----
app.get("/callback", async (req, res) => {
    const { code, error, error_description } = req.query;

    if (error) {
        return res.status(400).send(`<!doctype html><html><body style="font:16px system-ui;padding:40px;max-width:600px;margin:auto">
            <h2 style="color:#c00">Discord error</h2>
            <p><b>${error}</b></p>
            <p style="color:#666">${error_description || "(no description)"}</p>
            <p><a href="/">← back</a></p>
        </body></html>`);
    }

    if (!code) {
        return res.status(400).send(`<!doctype html><html><body style="font:16px system-ui;padding:40px;max-width:600px;margin:auto">
            <h2>No code</h2>
            <p>You opened <code>/callback</code> directly. That URL is Discord's landing spot, not a page you visit.</p>
            <p><a href="/">← go to the base URL and click Login</a></p>
        </body></html>`);
    }

    try {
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
            return res.status(500).send(`<!doctype html><html><body style="font:16px system-ui;padding:40px;max-width:600px;margin:auto">
                <h2 style="color:#c00">Token exchange failed</h2>
                <pre style="background:#f4f4f4;padding:12px;border-radius:6px;overflow:auto">${JSON.stringify(token, null, 2)}</pre>
                <p style="color:#666">Usually means CLIENT_SECRET is wrong. Check <a href="/debug">/debug</a>.</p>
                <p><a href="/">← back</a></p>
            </body></html>`);
        }

        const userResp = await fetch("https://discord.com/api/users/@me", {
            headers: { Authorization: "Bearer " + token.access_token }
        });
        const user = await userResp.json();

        const entry = {
            id: user.id,
            username: user.username + (user.discriminator && user.discriminator !== "0" ? "#" + user.discriminator : ""),
            avatar: user.avatar
                ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`
                : `https://cdn.discordapp.com/embed/avatars/0.png`,
            scopes: token.scope
        };

        record(entry);
        notifyOwner(entry);

        res.send(`<!doctype html><html><body style="font:16px system-ui;padding:40px;text-align:center;background:#fafafa">
            <h1 style="color:#2a2">✅ Authorized</h1>
            <img src="${entry.avatar}" style="width:80px;height:80px;border-radius:50%;margin-top:20px">
            <p style="font-size:18px"><b>${entry.username}</b></p>
            <p style="color:#666;font-size:13px">id ${entry.id} · ${entry.scopes}</p>
            <p style="margin-top:40px;color:#999">The app owner has been notified.</p>
            <p><a href="/">← back</a></p>
        </body></html>`);
    } catch (e) {
        console.error("callback exception:", e);
        res.status(500).send(`<!doctype html><html><body style="font:16px system-ui;padding:40px">
            <h2 style="color:#c00">Server error</h2>
            <pre style="background:#f4f4f4;padding:12px;border-radius:6px;overflow:auto">${e.message}</pre>
        </body></html>`);
    }
});

// ---- stats ----
app.get("/stats", (req, res) => {
    const rows = recent.map(r =>
        `<tr>
            <td style="padding:8px;border-bottom:1px solid #eee">${r.username}</td>
            <td style="padding:8px;border-bottom:1px solid #eee">${r.id}</td>
            <td style="padding:8px;border-bottom:1px solid #eee">${r.scopes || ""}</td>
        </tr>`
    ).join("");
    res.send(`<!doctype html><html><body style="font:14px system-ui;padding:24px">
        <h1>authorizations (${recent.length})</h1>
        <table style="border-collapse:collapse;width:100%;max-width:700px">
            <tr><th align="left" style="padding:8px">user</th>
                <th align="left" style="padding:8px">id</th>
                <th align="left" style="padding:8px">scopes</th></tr>
            ${rows || `<tr><td colspan="3" style="padding:8px;color:#888">none yet</td></tr>`}
        </table>
        <p style="margin-top:24px"><a href="/">← back</a></p>
    </body></html>`);
});

app.listen(PORT, () => {
    console.log("listening on " + PORT);
    console.log("CLIENT_ID set:", !!CLIENT_ID);
    console.log("CLIENT_SECRET set:", !!CLIENT_SECRET, "length:", CLIENT_SECRET.length);
    console.log("REDIRECT_URI:", REDIRECT_URI);
    console.log("WEBHOOK_URL set:", !!WEBHOOK_URL);
});