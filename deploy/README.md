# Deploying the KTDA Back Office to the UAT EC2 box

The KTDA Back Office is served on the UAT box (`3.226.168.177`) by nginx, under
`/admin/` on port `8185`, behind the shared ALB **ktda-apps-lb** that already
fronts the KTDA stub apps (`/backoffice`, `/farmer`, `/agent`, `/merchant` on
8181-8184) and terminates TLS. nginx serves the built SPA and reverse-proxies
the backends on the **same box over plaintext localhost**, so there is no CORS,
the engine's session cookie works, and none of the self-signed-certificate
trouble a Cloudflare Pages build hits.

Public URL: **https://ktda-apps-lb-1116460916.us-east-1.elb.amazonaws.com/admin/**

| Browser calls | nginx forwards to |
|---|---|
| `/admin/tok/*` | the accounting engine, `127.0.0.1:8086/api/*` (sign-in, session, live data) |
| `/admin/omni/*` | omnichannel's staff endpoints, `127.0.0.1:8087/*` |
| `/admin/farm/*` | channel-api's farm staff API, `127.0.0.1:5331/api/backoffice/farm/*` (signed-in staff only; see "Farm staff API") |
| anything else under `/admin/` | the app (`/var/www/ktda-bo-admin`, falling back to `index.html`) |
| `/` | a `200 ok` health stub for the ALB target group |

The SPA is built with **Vite base `/admin/`** (and React Router basename
`/admin`), and `VITE_TOK_BASE=/admin/tok` / `VITE_OMNI_BASE=/admin/omni`, so
every asset and API URL carries the prefix the ALB routes on.

## Institution scoping (and a UAT security note)

omnichannel runs its **dev profile** on UAT: it scopes every operator call to
the institution in `X-Dev-Institution` and names the actor in `X-Dev-Subject`,
and needs **both** headers or it falls back to its own default institution. The
`/admin/omni/` location sets them itself, overriding anything the browser
sends:

- `X-Dev-Institution: 2d878f14-0d76-4aa0-b9d7-ffe4ace1562e` (KTDA), from the
  config, so a client cannot choose the institution;
- `X-Dev-Subject`: the signed-in operator. The back office sends the staff
  member's subject (`staff:<email>`) as `X-Operator-Subject` on every
  omnichannel call, and nginx passes it on as `X-Dev-Subject` (the
  `$ktda_bo_operator` map). Anything not of that shape, or no header (curl, the
  deploy smoke check), is the shared `ktda-operator`, as before. Payment runs
  need this: omnichannel's maker-checker refuses a release by the operator who
  submitted the run, so with one shared subject no run could be released.

`/admin/omni/api/operator/bulk-loads/upload` has its own location: 100 MB body
(a 600,000-line SAP file is about 85 MB) and 10-minute body, send and read
timeouts. The rest of `/admin/omni/` keeps 64 MB and 300 s. (Omnichannel itself takes
bulk files up to 200 MB, `BULK_LOAD_MAX_FILE_SIZE`; this site's 100 MB is the lower limit, and the
back office refuses a larger file before sending it.)

> **Security (UAT only):** there is no session gate in front of
> `/admin/omni/*`, and the operator subject is what the browser says it is. It
> keeps honest operators apart; it does not stop one posing as another. This is
> acceptable for the UAT dev environment only. Production must use the secured
> omnichannel profile with real staff tokens (the Cloudflare `functions/omni`
> proxy and the dev proxy already derive the subject from the verified engine
> session and ignore `X-Operator-Subject`).

## Farm staff API (Crop health, Cover, Advances)

The Farm pages call `/admin/farm/<path>`, which nginx forwards to channel-api's
`/api/backoffice/farm/<path>` on `127.0.0.1:5331` (ktda
`docs/nawiri-farm-features/CONTRACT.md` §10).

**channel-api owns who may do what.** Every call carries the member's engine
session as `X-Staff-Cookie`. channel-api asks the engine (`GET /api/auth/me`)
who that is, then omnichannel's staff directory (`GET
/api/operator/staff/me`) whether they are an active member and which
permission keys they hold. Reads need an active member; deciding a hail
claim, confirming or closing an outbreak and answering a case need
`act:approvals.decide`; approving a payout needs `act:payouts.release`. The
maker and checker it stores are the member's email, the officer name their
full name; a different name in the body is refused. Its refusals, all JSON
with a `code`: 401 `signedOut`, 403 `notStaff`, 403 `notAllowed`, 403
`actorMismatch`, 503 `staffCheckUnavailable`, and 422 `makerChecker` (the
checker made the payout). The pages show each in plain words, and grey out
the actions a member's keys do not allow, with the reason.

**The `/admin/farm/` location is the gateway in front of it:**

- **Only the calls the pages make.** The `$ktda_bo_farm_allowed` map lists each
  method and path (ids must be UUIDs, photo indexes small numbers; anchored
  with `\z`) and the only query is `?status=<word>`. Anything else is a JSON
  404 (`{"code":"notFarmCall"}`) that never reaches channel-api.
- **A first gate on the session.** `auth_request` asks the engine's `GET
  /api/auth/me` (the check `functions/omni`'s `signedIn()` makes) with the
  caller's cookie and no other header, so a call with no session never reaches
  channel-api (JSON 401 `signedOut`).
- **The session goes on, the token is added.** Every browser header is dropped
  (`proxy_pass_request_headers off`), `Authorization` included; only `Accept`,
  `Content-Type` and `Idempotency-Key` go on, the engine's `JSESSIONID` cookie alone
  (never the host's other cookies) goes as `X-Staff-Cookie` and to the session check, and `Authorization: Bearer <FARM_STAFF_TOKEN>` comes from
  `/etc/nginx/ktda-bo-farm-token.conf`. `FARM_STAFF_TOKEN` opens
  `/api/backoffice/farm/**` and nothing else; the gateway never carries
  channel-api's `KTDA_SERVICE_TOKEN`.
- **nginx's own errors are JSON too:** the session check failing (engine down)
  is 503 `staffCheckUnavailable`, channel-api down or slow is 503
  `farmUnavailable`, a body over 64 KB is 413 `tooLarge`. channel-api's own
  answers pass through untouched.
- **Small and uncached.** JSON bodies only (`client_max_body_size 64k`);
  every answer, photos included, goes back `Cache-Control: no-store` and
  `X-Content-Type-Options: nosniff`.

The engine's `JSESSIONID` reaches `/admin/farm/`: the engine runs with no
servlet context path, so its cookie `Path` is `/`, and `/admin/tok/` passes the
engine's `Set-Cookie` on unchanged (no `proxy_cookie_path`).

`provision-ktda-bo-admin.sh` writes `/etc/nginx/ktda-bo-farm-token.conf`
(owner root, mode 600, SELinux-labelled) from `FARM_STAFF_TOKEN` in
channel-api's `/home/ec2-user/ktda-channel-api/app.env` (override with
`CHANNEL_ENV=`; ktda's `deploy/provision-channel-api.sh` generates it). It
never prints the token, refuses an `app.env` that is not root-owned with mode
600 or 400, refuses a `FARM_STAFF_TOKEN` equal to `KTDA_SERVICE_TOKEN` or to
the development token, and refuses a token an nginx string cannot carry
safely. A refusal still writes the 503 include (so nginx keeps loading) and
then stops the deploy; the include is written before the site config that
includes it, and a failed run removes its temporary copy. Without a
`FARM_STAFF_TOKEN` the include answers `503 farmNotConfigured`, and the Farm
pages say the farm service is not connected; the rest of the back office is
unaffected. **Provision channel-api first, and re-run this provisioning (or a
deploy) after channel-api's farm staff token changes.**

With the simulated insurer and lender off on UAT (no `KTDA_DEMO_SEED`),
channel-api refuses to pay any payout (`409 coverClosed`, shown to staff as
"The partner insurer is not live on this server yet").

Check it after a deploy, on the box:

```
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8185/admin/farm/payouts   # 401: no session
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8185/admin/farm/nope      # 404: not a farm call
sudo stat -c '%a %U' /etc/nginx/ktda-bo-farm-token.conf                              # 600 root
```

In development the Vite dev server is the gateway (`vite.config.ts`), with the
same allow-list, session gate and `X-Staff-Cookie`: set `FARM_STAFF_TOKEN` (and
`FARM_API_TARGET` when channel-api is not on `http://127.0.0.1:5331`) in the
environment or an untracked `.env.local`, with `TOK_TARGET` for the session
check. Without `FARM_STAFF_TOKEN` it falls back to `KTDA_SERVICE_TOKEN` and
warns. It verifies the engine's TLS certificate unless
`FARM_DEV_INSECURE_TLS=1`. It leaves the maker, checker and officer checks to
channel-api, and refuses a write whose body is not a JSON object (400).
Running with `VITE_FARM_BASE=mock` puts the Farm pages on the in-browser demo
instead.

## Deploy

**Option A — GitHub Actions.** *Actions → Deploy to EC2 → Run workflow.* It
builds, provisions nginx on `:8185`, syncs the build and runs a smoke check
(`GET /admin/` is 200, and `/admin/omni/api/operator/institutions` returns
KTDA). Pushing to `main` does not deploy — it only runs when started by hand.

Needs the repository secret the KTDA stub apps' deploy uses:

```
gh secret set UAT_EC2_SSH_KEY --repo baracel-dev/ktda-bo-admin < uat.pem
```

**Option B — by hand**, from the repo root (when the box is reachable only from
your machine, e.g. via EC2 Instance Connect):

```
deploy/deploy.sh 3.226.168.177 ~/keys/uat.pem
```

Both end with the same smoke check.

## One-time: add the ALB route

The ALB does not yet route `/admin` anywhere. Once, create a target group for
`:8185`, register the box, and add a path rule on the HTTPS:443 listener
(reusing the existing cert) — alongside the stub apps' rules, without touching
them:

```
LB=ktda-apps-lb-1116460916.us-east-1.elb.amazonaws.com           # region us-east-1
VPC=$(aws ec2 describe-instances --region us-east-1 --instance-ids i-0e1cdfbe0495615bb \
      --query 'Reservations[0].Instances[0].VpcId' --output text)

TG=$(aws elbv2 create-target-group --region us-east-1 --name ktda-bo-admin-tg \
      --protocol HTTP --port 8185 --vpc-id "$VPC" --target-type instance \
      --health-check-path / --matcher HttpCode=200 \
      --query 'TargetGroups[0].TargetGroupArn' --output text)

aws elbv2 register-targets --region us-east-1 --target-group-arn "$TG" \
      --targets Id=i-0e1cdfbe0495615bb,Port=8185

L443=$(aws elbv2 describe-listeners --region us-east-1 \
      --load-balancer-arn $(aws elbv2 describe-load-balancers --region us-east-1 \
        --names ktda-apps-lb --query 'LoadBalancers[0].LoadBalancerArn' --output text) \
      --query "Listeners[?Port==\`443\`].ListenerArn" --output text)

aws elbv2 create-rule --region us-east-1 --listener-arn "$L443" --priority 50 \
      --conditions Field=path-pattern,Values='/admin,/admin/*' \
      --actions Type=forward,TargetGroupArn="$TG"
```

## What `provision-ktda-bo-admin.sh` does (idempotent)

Installs nginx if missing, installs `nginx/ktda-bo-admin.conf`, creates
`/var/www/ktda-bo-admin` and labels it for SELinux, allows nginx to listen on
`:8185` (`http_port_t`) and to make outbound connections
(`httpd_can_network_connect`, without which the proxies 502), writes the farm
gateway's root-only token include (see "Farm staff API"), opens `:8185` in
firewalld if it is running, then `nginx -t` and enables nginx. It shares the
`/tmp/ktda-provision.lock` flock with the stub apps' provisioning so concurrent
deploys don't race on the SELinux policy store.

## Prerequisites

The engine (`8086`) and omnichannel (`8087`) running on the box, and channel-api
(`5331`, ktda `deploy/provision-channel-api.sh`) for the Farm pages — both already
front the `tokenization-engine-lb` / `tokenization-omnichannel-lb` target groups
and report healthy. If the engine is down the app loads but calls return 502.
