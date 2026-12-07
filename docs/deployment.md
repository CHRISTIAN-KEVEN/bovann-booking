# Deployment: staging

_Added 2026-11-24._ Staging is a copy of the site the client can open at any time, updated automatically a few minutes after each merge to `main`. Payments and seller sign-in codes are **simulated**; emails are caught by an inbox on the site itself, so no real customer is ever contacted.

## How it works

```
merge to main ─▶ CI (tests + staging stack smoke test) ─▶ "Deploy staging" workflow
                                                              │ builds 2 images, pushes them to ghcr.io
                                                              │ SSH to the server as `deploy`
                                                              │ (deploy.sh: backup, migrations, start, check)
                                                              ▼
              VPS (Ubuntu 24.04, Docker Compose, /opt/bovann/staging)
              caddy  :443  HTTPS (Let's Encrypt), site open with a "demo" banner, noindex
                ├── /api/*      ─▶ api   (NestJS, DEPLOY_ENV=staging)
                ├── /mailpit/   ─▶ mailpit (every email staging sends; password required)
                └── everything else ─▶ web (Next.js, simulated payment buttons)
              mysql (data volume, no port) · backup (backup.sh: nightly at 02:00 UTC, 14 kept;
                                                     before each deploy, 5 kept)
```

- **Images** (`bovann-api`, `bovann-web-staging`) are tagged with the commit SHA, so every deploy can be traced to a commit and rolled back. The website image is named `-staging` because the simulated payment buttons are built into it. The server keeps the current and previous images; older ones are deleted (ghcr.io keeps them all).
- **The workflow only accepts a full commit SHA** as the version, since it ends up in a command on the server. Only the build job can push images; the job that talks to the server can only read them.
- **`deploy.sh`** pulls the images, starts MySQL, makes a **pre-deploy backup** (except on the very first deploy), runs the migrations (skipped on a rollback, see below), seeds the reference data **only on the first deploy** (the seed rewrites hours and settings, which would erase the client's changes), starts everything, then waits until `https://<domain>/healthz` answers. It stops at the first error.
- **The smoke test** (`smoke-test.sh`) checks the site from outside: the site is open and shows the demo banner in French and English, the email inbox needs its password, pages answer in French and English, the API answers, pages carry `noindex`. In CI it also books a slot, pays by simulation, downloads the receipt, checks the slot can't be booked twice and that the owners' email arrived. After a real deploy it runs read-only, so it leaves no test bookings on the client's staging.
- **Backups** (`backup.sh`): a dump counts only if `mysqldump` succeeded and wrote its "Dump completed" line; a failed or partial dump is deleted and logged, so it never replaces a good one.
- **Every pull request** builds both images and runs this whole stack in CI (first deploy, booking, a backup, second deploy with its pre-deploy backup, a rollback over a newer database, a restore), so a broken Dockerfile, migration or script is caught before it reaches `main`.
- **Secrets** stay on the server (`/opt/bovann/staging/.env`, created by `setup-server.sh` with random values) and in GitHub's encrypted secrets. Nothing secret is in git or in the images.

## One-time setup (about 30 minutes)

You need: a VPS, a domain or subdomain pointing to it (a free [DuckDNS](https://www.duckdns.org) name such as `ocdlive-staging.duckdns.org` works), and admin rights on the GitHub repository.

1. **Create the server.** Ubuntu 24.04, 2 vCPU and 4 GB RAM are enough (Hetzner CX22-type, DigitalOcean or Contabo). Add your own SSH key when creating it.
   - **On Contabo:** choose the Ubuntu 24.04 image (or "Reinstall" it from the panel) and paste your SSH public key in the order or reinstall form. Without a key, Contabo emails a root password: then run `ssh-copy-id root@<server-ip>` from your laptop before step 4, and change that password (`passwd`), because `setup-server.sh` turns off password login only when root has a key.
   - Contabo servers also get an IPv6 address: point the domain to the **IPv4** address (an `A` record).
   - Contabo has no firewall in front of the server by default: `setup-server.sh` turns on the server's own (SSH, HTTP, HTTPS only).
2. **Point the domain to the server** (its IPv4 address).
   - **DuckDNS (free):** sign in at duckdns.org, add a subdomain (for example `ocdlive-staging`), type the server's IPv4 address in its "current ip" field and click "update ip". Leave its IPv6 field empty (Let's Encrypt would try IPv6 first). The address is then `ocdlive-staging.duckdns.org`. The server's IP is fixed, so this is done once; no update script is needed. DuckDNS is on the Public Suffix List, so Let's Encrypt treats each DuckDNS subdomain as its own domain.
   - **Your own domain:** create an `A` record, for example `staging.your-domain.com` → the server's IPv4. On Cloudflare, leave the cloud **grey (DNS only)**, so the server can get its HTTPS certificate.
   - Check before step 4: `ping <your-domain>` from your laptop must show the server's IP.
3. **Create the deploy key** on your laptop (it lets GitHub, and only GitHub, deploy):
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/bovann_staging_deploy -C github-deploy -N ""
   ```
4. **Prepare the server** (as root, replace the domain):

   ```bash
   ssh root@<server-ip>
   curl -fsSL https://raw.githubusercontent.com/CHRISTIAN-KEVEN/bovann-booking/main/infra/staging/setup-server.sh -o setup-server.sh
   bash setup-server.sh <your-domain> "<content of ~/.ssh/bovann_staging_deploy.pub>"
   ```

   It prints the **email inbox password once**: save it in your password manager. It also turns off SSH password login when root already has an SSH key.

   The `deploy` user can run Docker, which on Linux is equivalent to root: its key must stay in GitHub's secrets only.

5. **Add the GitHub settings** (repository → Settings → Environments → New environment `staging`), or from your laptop with `gh`:
   ```bash
   gh api -X PUT repos/CHRISTIAN-KEVEN/bovann-booking/environments/staging   # create the environment first
   gh secret set STAGING_HOST --env staging --body "<server-ip>"
   gh secret set STAGING_SSH_KEY --env staging < ~/.ssh/bovann_staging_deploy
   ssh-keyscan -t ed25519 <server-ip> | gh secret set STAGING_KNOWN_HOSTS --env staging
   gh secret set STAGING_PASSWORD --env staging        # paste the email inbox password
   gh variable set STAGING_DOMAIN --env staging --body "<your-domain>"
   ```
   Optional: `STAGING_STUDIO_CONTACT_PHONE` (variable) for the conditions page.
6. **First deploy:** GitHub → Actions → **Deploy staging** → Run workflow. About 10 minutes the first time.
7. **Create the first admin account** on the server:
   ```bash
   cd /opt/bovann/staging
   docker compose --env-file .env --env-file release.env run --rm api \
     node dist/admin/create-admin.js --email <their email> --name "<their name>"
   ```
   It prints a temporary password, changed at first sign-in.
8. **Share with the client:** the address and, **separately**, their admin sign-in. The site itself needs no password (decided 2026-12-07): every page shows a "demo site, payments simulated" banner, and search engines are kept out. Tell them to use **made-up names and phone numbers only**: the site is open, and with simulated codes anyone can sign in as any seller number.

## Security model

**No AI agent, and no one but Keven, ever needs his SSH key, the root password, the database passwords or the server's secrets.** Agents work in the repository and through GitHub; they never connect to the server. Deploying goes only through GitHub Actions, with a dedicated deploy key, to a dedicated `deploy` user.

### Who holds which credential

| Credential                         | Where it lives                                                                                  | Who sets it                                                                   | Used by                                                                                           |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Keven's own SSH key                | Keven's laptop; public half in the server's `/root/.ssh/authorized_keys`                        | Keven (Contabo order form or `ssh-copy-id`)                                   | Keven only, to administer the server                                                              |
| Contabo root password              | Keven's password manager. SSH refuses passwords, but it still opens Contabo's VNC console       | Keven changes the emailed one (`passwd`)                                      | Keven, only if SSH is ever lost (VNC console)                                                     |
| Deploy key, private half           | GitHub secret `STAGING_SSH_KEY` (environment `staging`)                                         | Keven (`gh secret set`)                                                       | The deploy job only                                                                               |
| Deploy key, public half            | Server: `/home/deploy/.ssh/authorized_keys` (the only key there), with `restrict`               | `setup-server.sh`                                                             | sshd                                                                                              |
| Server address and fingerprint     | GitHub secrets `STAGING_HOST`, `STAGING_KNOWN_HOSTS`; variable `STAGING_DOMAIN`                 | Keven                                                                         | The check job (host, domain) and the deploy job (the fingerprint stops it talking to an impostor) |
| Email inbox password (`/mailpit/`) | Keven's password manager; GitHub secret `STAGING_PASSWORD`; on the server only as a bcrypt hash | Generated by `setup-server.sh`, shown once (¹)                                | Keven, to read the emails staging sends; the outside check after each deploy                      |
| Database passwords, `OTP_SECRET`   | Server only: `/opt/bovann/staging/.env` (mode 600, owner `deploy`)                              | Generated by `setup-server.sh`                                                | The containers; never in GitHub, git or images                                                    |
| HTTPS certificate and its key      | Server only: Docker volume `caddy-data`                                                         | Caddy, from Let's Encrypt                                                     | Caddy                                                                                             |
| Registry token (`GITHUB_TOKEN`)    | Created by GitHub for each job, expires when the job ends                                       | Automatic                                                                     | Build job: push images; deploy job: pull only (`packages: read`)                                  |
| Client admin account               | Their password manager                                                                          | Keven creates it on the server (temporary password, changed at first sign-in) | The client                                                                                        |
| DuckDNS account                    | Keven's account                                                                                 | Keven                                                                         | Not used by the deployment (the IP is fixed, so no update token is needed)                        |

(¹) While `setup-server.sh` hashes it, the inbox password is briefly an argument of a local `docker run` (Caddy's `hash-password` can't read it from a pipe): visible for a second to whoever is logged in on the server (only root and `deploy` exist, and both can already read every secret). It protects test emails only, not a customer secret.

**Keven configures by hand:** his SSH key, the root password change, the deploy key pair, the DuckDNS name, the five GitHub settings, the client's admin account. **GitHub Actions uses automatically:** the four `STAGING_*` secrets, the `STAGING_DOMAIN` variable (and `STAGING_STUDIO_CONTACT_PHONE` if set, checked as a phone number and handed to the build job, which never sees the secrets) and its own `GITHUB_TOKEN`. Only the check and deploy jobs are attached to the `staging` environment; the build job, which can push images, is not. **Stays on the server:** `/opt/bovann/staging/.env`, the certificate, the database and its backups.

### How the server pulls private images

At each deploy, the deploy job sends its own `GITHUB_TOKEN` to the server over the SSH connection (on stdin, never in a command line or a file in git), the server runs `docker login ghcr.io` with it, pulls the two images, and runs `docker logout`, **whether the deploy succeeded or not**. That token is read-only for packages (`packages: read`) and expires when the job ends, so nothing usable stays on the server. The images are linked to this repository (`org.opencontainers.image.source` label), which is what lets the repository's token pull them. No personal access token is created and none is stored on the server.

**Private or public images?** The repository itself is public, so the images hold nothing that isn't already public (the code, and no secrets: those are only on the server). After the first deploy, check the two packages' visibility (GitHub → your profile → Packages → each package → Package settings). Private is the tidy choice; the deploy works either way.

### The `deploy` user and its key

- The key is generated for this purpose only; its private half exists only in GitHub's encrypted secrets (delete the local copy once it's stored, or keep it offline to rotate later).
- It is the **only** key in `/home/deploy/.ssh/authorized_keys`. **Rotating it:** make a new pair, run `setup-server.sh` again with the new public key (it replaces the old one), then update the `STAGING_SSH_KEY` secret.
- It carries `restrict`: no port forwarding (tested: "administratively prohibited"), no agent or X11 forwarding, no interactive terminal. It **can still run any command** as `deploy`.
- **Honest limit:** `deploy` is in the `docker` group, and on Linux the Docker group is equivalent to root. So whoever holds this key effectively controls the server. The protection is the key itself: in GitHub's encrypted secrets only, usable only by the `staging` environment on `main`, host fingerprint pinned, rotated if ever exposed. A rootless setup is possible later, at the cost of more moving parts.

### Network

- Only Caddy publishes ports: 80 (certificate checks, then redirect) and 443. **MySQL, the API, the website and the inbox publish none**; they talk on the stack's private Docker network.
- The server's firewall (`ufw`) allows SSH, 80 and 443 only; Contabo has no firewall in front by default. Note that Docker's published ports bypass `ufw`, which is why nothing but Caddy is published.
- SSH: keys only, root by key only (`PermitRootLogin prohibit-password`).
- **The site and the API are open** (product owner, 2026-12-07: a password on every visit was a burden for the client). Every page shows "Site de démo : paiements simulés" (and in English), search engines are kept out (`noindex`, `robots.txt`), and the API keeps its own limits per connection.
- **Accepted on staging:** anyone who finds the address can make bookings paid by simulation, confirm or fail pending simulated payments (the `/api/v1/dev/…` endpoints exist only with simulated payments), or sign in as a seller with the code shown on screen. So staging must hold **made-up names and phone numbers only**; reset it if it fills up.
- **The email inbox (`/mailpit/`) keeps a password,** because the emails show customers' names, phone numbers and business details.

### Who can use the secrets

GitHub gives the `staging` secrets to workflows that run for `main`. Anyone who can change a workflow on `main` could therefore reach them, which is why workflow and `infra/` changes always come through a reviewed pull request that Keven merges. Two GitHub settings make this a rule rather than a habit (Settings → Environments → `staging` → "Deployment branches": `main` only; Settings → Branches: protect `main`, require a pull request and passing CI).

### Deploys, health checks, migrations, rollback

1. **Before anything changes:** images pulled, then a **pre-deploy backup** (`predeploy-*`, last 5 kept apart from the nightly ones). A failed pull or backup stops the deploy; the current version keeps serving.
2. **Migrations** run in a one-off container before the new version starts. If one fails, the deploy stops with a clear message, the current version keeps serving, and the pre-deploy backup is there if the database needs restoring (MySQL can't undo table changes): `./restore.sh` (below), then deploy the previous or a fixed version.
   - If the database already has migrations the version being deployed doesn't know (a **rollback**), they are skipped with a message, not failed.
   - If the database and the version disagree both ways (each has migrations the other lacks), the deploy refuses rather than guess.
3. **Start and health checks:** MySQL, the API (`/health/ready`) and the website have health checks; Compose waits for them (Caddy, Mailpit and the backup container have none: Caddy is checked next). Then `deploy.sh` waits for `https://<domain>/healthz` through Caddy, then the workflow checks the site from outside (password required, pages in French and English, API, `noindex`).
4. **Rollback:** Actions → Deploy staging → Run workflow, with the commit SHA of the previous deploy. Code rolls back; migrations don't (they are skipped, see 2), which is why every migration must work with the previous code (CLAUDE.md conventions). For a bad migration: restore the pre-deploy backup with `./restore.sh` (it leaves the API and website stopped, so no code runs on a database it wasn't built for), then deploy the previous SHA, which starts them.
5. **If the site doesn't come up** after a deploy, `deploy.sh` fails with the last logs and the exact rollback command; the workflow run turns red.

## Everyday operations

| Need                      | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deploy                    | Merge a PR into `main`. Progress: GitHub → Actions → Deploy staging.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| See emails sent           | `https://<domain>/mailpit/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Roll back                 | Actions → Deploy staging → Run workflow, with the SHA of the previous deploy (shown in each run's summary). Migrations are not undone, so a migration must keep working with the previous version of the code (add first, remove in a later release). A rollback to a version from before 2026-12-07 has no demo banner, so the outside check fails on that one line although the deploy worked.                                                                                                               |
| Logs                      | `cd /opt/bovann/staging && docker compose --env-file .env --env-file release.env logs -f api`                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Make a backup now         | `docker compose … exec backup /bin/bash /backup.sh once` (`…` = `--env-file .env --env-file release.env`, in `/opt/bovann/staging`)                                                                                                                                                                                                                                                                                                                                                                            |
| Restore a backup          | In `/opt/bovann/staging`: `./restore.sh --list` (nightly `bovann-*`, pre-deploy `predeploy-*`, pre-restore `prerestore-*`), then `./restore.sh <file> --yes`. It saves the current database first, stops the API and website, recreates the database (so a half-applied migration leaves nothing behind) and imports. The API and website **stay stopped**: start them by deploying the version that matches the backup (Run workflow with the previous SHA after a bad migration, the current one otherwise). |
| Change the inbox password | See "Changing the inbox password" below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Reset staging to empty    | `docker compose … down -v` (deletes all data), then redeploy.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

### Changing the inbox password

On the server, in `/opt/bovann/staging`:

```bash
NEW="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)"
HASH="$(docker run --rm caddy:2.10 caddy hash-password --plaintext "$NEW")"
grep -v '^STAGING_AUTH_HASH=' .env > .env.new && echo "STAGING_AUTH_HASH='$HASH'" >> .env.new && cat .env.new > .env && rm .env.new
docker compose --env-file .env --env-file release.env up -d caddy
echo "New inbox password: $NEW"
```

Save it in your password manager, then update the GitHub secret: `gh secret set STAGING_PASSWORD -R CHRISTIAN-KEVEN/bovann-booking --env staging`.

## Not done yet (before production)

- **Off-site backups:** dumps stay on the server for now; copy them to object storage (e.g. Backblaze B2 or S3) before real data matters.
- **Uptime alerts:** point a free monitor (UptimeRobot, Better Stack) at `https://<domain>/healthz`.
- **Changing the address later** (for example to the production domain, or if DuckDNS is ever unreliable): point the new name to the server, change `STAGING_DOMAIN` in `/opt/bovann/staging/.env` and in the GitHub variable, then re-run the deploy workflow; Caddy gets the new certificate by itself. Re-running `setup-server.sh` doesn't change it (it keeps an existing `.env`).
- **Production** reuses this setup with `DEPLOY_ENV=production`: no simulated payments or codes (the API refuses to start with them), a real payment provider, real emails, no site password, its own server or at least its own database.
