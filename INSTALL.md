# Installing AI Interview Room

How to run it on a VPS that already has **Coolify** and **Nginx Proxy Manager** (NPM owns ports 80/443, Coolify's own proxy stays stopped). This is how the live demo at https://ai-interview.apps.anish3d.com is hosted. Plain Docker and plain Node setups are at the end.

```
Internet ─HTTPS─► Nginx Proxy Manager ─► ai-interview-room:3001 (alias on the "coolify" Docker network)
                                          ├─ /        built React app
                                          └─ /api/*   Express API → Agora ConvoAI REST, LLM, Anam
Browser ◄──────── Agora RTC (voice + avatar video), direct to Agora's network, not through the VPS
```

## What you need
- Agora project with **App ID + App Certificate**, a **Customer ID + Secret** (Developer Toolkit → RESTful API), and **Conversational AI** enabled.
- An OpenAI-compatible LLM key, a TTS key (Murf, ElevenLabs…), and optionally an Anam key + avatar ID.
- A DNS record for your subdomain pointing at the VPS.

## 1. DNS
At your DNS provider, add an **A record**: `ai-interview.apps` → your VPS public IP. Check it: `nslookup ai-interview.apps.anish3d.com` returns the IP.

## 2. Coolify
1. **+ New → Public Repository** → `https://github.com/anishTPM/ai-interview-room`, branch `main`.
2. Build Pack **Docker Compose** · Base Directory `/` · Compose Location `/docker-compose.yaml`.
3. **Domains:** leave **empty** (NPM handles the domain and HTTPS).
4. **Environment Variables** (untick *Available at Buildtime* for every secret):

   | Variable | Notes |
   |---|---|
   | `AGORA_APP_ID`, `AGORA_APP_CERTIFICATE` | Agora console → project |
   | `AGORA_CUSTOMER_ID`, `AGORA_CUSTOMER_SECRET` | Agora console → RESTful API |
   | `LLM_URL`, `LLM_API_KEY`, `LLM_MODEL` | Any OpenAI-compatible chat completions endpoint |
   | `TTS_VENDOR`, `TTS_PARAMS_JSON` | e.g. `murf` and its JSON (see `.env.example`) |
   | `ANAM_API_KEY`, `ANAM_AVATAR_ID` | Optional video avatar. More accounts: `_2`, `_3`, or add them on `/admin` |
   | `ADMIN_TOKEN` | Required. `openssl rand -base64 24` |
   | `MAX_LIVE_SESSIONS` | Interviews at the same time (default 2) |
   | `OWNER_NAME`, `OWNER_URL`, `OWNER_LINKEDIN` | Optional credit, e.g. `Anish`, `https://anish3d.com`, `https://www.linkedin.com/in/anish3d` |
   | `POSTHOG_KEY`, `POSTHOG_HOST` | Optional PostHog page analytics, cookieless. Project API key (`phc_…`) and `https://us.i.posthog.com` or `https://eu.i.posthog.com`. Turn on cookieless tracking in the PostHog project settings |
   | `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID`, `POSTHOG_SINCE` | Optional: people here now and total page views on the home page. Personal API key (`phx_…`) with Query Read only (keep it secret), the project number, and the start date |

5. **Deploy**, then enable **Auto Deploy** so every push to `main` redeploys.

Access codes, counters and Anam minute counts live in the `interview-data` volume, so they survive redeploys.

Checks on the VPS:
```bash
docker ps --format 'table {{.Names}}\t{{.Status}}' | grep app-          # healthy
docker logs $(docker ps -qf name=app-) 2>&1 | tail -20                   # "live mode", starter codes on first run
docker exec nginx-proxy-manager getent hosts ai-interview-room           # an IP = NPM can reach it
```

## 3. Nginx Proxy Manager
**Proxy Hosts → Add Proxy Host**
- Domain `ai-interview.apps.anish3d.com` · Scheme `http` · Forward hostname **`ai-interview-room`** · Port **`3001`** · Block Common Exploits
- SSL: Let's Encrypt · Force SSL · HTTP/2
- Advanced:
  ```
  client_max_body_size 10m;
  proxy_read_timeout 120s;
  ```

## 4. First use
1. Open `https://<your domain>/admin`, enter `ADMIN_TOKEN`, and create Quick / Standard codes (the starter codes are also in the logs).
2. Open the home page, enter a code, paste a job post, and allow the microphone.

## Troubleshooting
| Symptom | Fix |
|---|---|
| Deploy fails: `Set ADMIN_TOKEN` | Add `ADMIN_TOKEN` in Coolify's environment variables |
| NPM shows 502 | NPM isn't on the `coolify` network (`docker network connect coolify nginx-proxy-manager`), or the forward host isn't `ai-interview-room` |
| Page says rehearsal mode | One of the Agora, LLM or TTS variables is missing; the log lists which |
| Microphone blocked | Use the https address |
| No video avatar, voice works | Anam key out of minutes or wrong avatar ID; see `/admin` → Video interviewer |

## Plain Docker (no Coolify)
```bash
git clone https://github.com/anishTPM/ai-interview-room && cd ai-interview-room
cp .env.example .env    # fill it in
docker network create coolify 2>/dev/null || true   # or rename the network in docker-compose.yaml
docker compose up -d --build
```
Point your reverse proxy at `ai-interview-room:3001` on that network.

## Plain Node + nginx
See [deploy/DEPLOY.md](deploy/DEPLOY.md) (systemd service and nginx config).
