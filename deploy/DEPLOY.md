# Deploying Interview Room on your VPS

The app is one Node process. It serves the built web app and the API on port 3001, and nginx in front of it handles HTTPS. Browsers only allow the microphone on HTTPS (or localhost), so a domain and a certificate are required.

**What it needs:** Ubuntu or Debian, Node 20+, nginx, certbot, and a domain or subdomain whose DNS points at the VPS, e.g. `interview.yourdomain.com`.

## 1. Copy the app

```bash
sudo useradd --system --home /opt/interview-room --shell /usr/sbin/nologin interview
sudo mkdir -p /opt/interview-room /var/lib/interview-room
sudo chown -R interview:interview /opt/interview-room /var/lib/interview-room

# from your laptop, in the project folder (skips node_modules, .env, data):
rsync -av --exclude node_modules --exclude .env --exclude data --exclude dist --exclude .impeccable ./ user@your-vps:/tmp/interview-room/
# on the VPS:
sudo rsync -a /tmp/interview-room/ /opt/interview-room/ && sudo chown -R interview:interview /opt/interview-room
cd /opt/interview-room
sudo -u interview npm ci
sudo -u interview npm run build
```

## 2. Secrets

Create `/opt/interview-room/.env` with the same keys as your local `.env`. Then:

- Set a **new** long random `ADMIN_TOKEN`, not your local one: `openssl rand -base64 24`
- Set `MAX_LIVE_SESSIONS` to the number of interviews you're willing to pay for at the same time. Keep it at or below your Anam plan's concurrent-session limit.

```bash
sudo chmod 600 /opt/interview-room/.env && sudo chown interview:interview /opt/interview-room/.env
```

## 3. Run it as a service

```bash
sudo cp deploy/interview-room.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now interview-room
journalctl -u interview-room -f
```

On first start the log prints three starter access codes (5, 10 and 15 minutes). You can also see them on the admin page.

## 4. HTTPS with nginx

Edit `deploy/nginx.conf` to use your domain, then:

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/interview-room
sudo ln -s /etc/nginx/sites-available/interview-room /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d interview.yourdomain.com
```

## 5. Hand out codes

Open `https://interview.yourdomain.com/admin` and paste your `ADMIN_TOKEN`. From there you can:

- create codes, choosing the minutes, number of questions, a use limit and an expiry date,
- switch codes off,
- see who is interviewing right now, and stop a session.

## Updating

```bash
rsync … (as in step 1)
cd /opt/interview-room && sudo -u interview npm ci && sudo -u interview npm run build
sudo systemctl restart interview-room
```

Codes and counters live in `/var/lib/interview-room`, so they survive updates. Interviews running at that moment end when the service restarts; the app stops their agents on the next start.
