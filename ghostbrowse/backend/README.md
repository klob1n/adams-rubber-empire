# GhostBrowse

Private, self-hosted remote Chromium browser. GitHub Pages serves the frontend; Node.js, Express and Playwright must run on a separate server you control.

## Security notes
- Password authentication, in-memory bearer sessions, rate limiting, exact CORS origin.
- Sessions and browser state are memory-only and expire after 30 minutes idle.
- Localhost, private IPv4/IPv6 ranges, local hostnames and unresolved destinations are rejected. Playwright requests are checked again.
- Optional hostname allowlist via ALLOWED_HOSTS. Maximum three sessions and five tabs per session.
- Do not expose port 3000 directly. Put it behind HTTPS, firewall it, and keep the container updated.
- This is an initial private-use implementation, not a security-audited public proxy. DNS checks are defense-in-depth, not a substitute for network egress controls. Configure the host/container firewall to deny private, loopback, link-local and cloud metadata ranges.
- Use only on networks and websites you are authorized to access. It is not designed to bypass managed-device, school, workplace or administrator-enforced controls.

## Docker setup
1. Copy .env.example to .env and set a random password of at least 20 characters.
2. Set FRONTEND_ORIGIN to https://klob1n.github.io (the exact GitHub Pages origin).
3. Build: docker build -t ghostbrowse ./ghostbrowse/backend
4. Run: docker run -d --name ghostbrowse --restart unless-stopped --env-file ghostbrowse/backend/.env -p 127.0.0.1:3000:3000 ghostbrowse
5. Configure a reverse proxy with a valid TLS certificate to localhost:3000.
6. Open the GitHub Pages GhostBrowse page, enter the HTTPS backend URL and password.

## Limitations
The first version uses screenshot refreshes rather than live video. It supports tabs, navigation, clicks, text typing and scrolling. Complex drag-and-drop, file transfer, downloads, popups, camera/microphone and precise touch gestures are not implemented.
