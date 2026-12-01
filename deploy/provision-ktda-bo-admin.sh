#!/usr/bin/env bash
# Idempotent provisioning for the KTDA Back Office on the UAT EC2 box
# (RHEL, SELinux Enforcing). Serves the built Vite SPA from /var/www/ktda-bo-admin
# under /admin/ on port 8185, and reverse-proxies the engine (8086) and
# omnichannel (8087) on localhost — see deploy/nginx/ktda-bo-admin.conf. The
# box-local port is reached only by the shared ALB (ktda-apps-lb). Safe to
# re-run on every deploy; it only changes what isn't already in place.
#
# Expects the site config at /tmp/ktda-bo-admin.conf (the deploy copies it there).
set -euo pipefail

PORT=8185
WEBROOT=/var/www/ktda-bo-admin
SITE_CONF_SRC=/tmp/ktda-bo-admin.conf
SITE_CONF_DST=/etc/nginx/conf.d/ktda-bo-admin.conf
# The farm gateway's token include (see below) and where it is read from.
FARM_TOKEN_CONF=/etc/nginx/ktda-bo-farm-token.conf
CHANNEL_ENV=${CHANNEL_ENV:-/home/ec2-user/ktda-channel-api/app.env}

# Serialize provisioning against the KTDA stub apps' deploys: semanage (the
# SELinux policy store) takes a global lock and racing calls fail. flock makes
# concurrent deploys take turns — the stub apps use the same lock file.
exec 9>/tmp/ktda-provision.lock
flock 9

echo "==> Ensuring nginx is installed"
rpm -q nginx >/dev/null 2>&1 || sudo dnf install -y nginx

echo "==> Writing the farm gateway's token include ($FARM_TOKEN_CONF; never printed)"
# /admin/farm/ (nginx/ktda-bo-admin.conf) adds channel-api's farm staff token so
# the browser never holds it. The token is channel-api's FARM_STAFF_TOKEN, which
# opens /api/backoffice/farm/** and nothing else (never its KTDA_SERVICE_TOKEN,
# which opens far more; this refuses to use a FARM_STAFF_TOKEN equal to it),
# read from channel-api's app.env (provision-channel-api.sh writes it there,
# owned by root, mode 600). That file must still be root-only, or this refuses, as
# provision-channel-api.sh refuses a loose Claude key. Without channel-api on
# this box the include answers 503 farmNotConfigured, so the rest of the back
# office deploys as before. Re-run this after channel-api's token changes.
# Written before the site config is installed, and always written (a refusal
# writes the 503 include, then stops the deploy): the site config includes it,
# so a missing file would fail nginx -t and every reload on the box.
farm_token=""
farm_refused=""
farm_tmp=""
# A failed run never leaves the temporary copy (it holds the token) behind.
trap '[ -n "$farm_tmp" ] && sudo rm -f "$farm_tmp"' EXIT
if sudo test -s "$CHANNEL_ENV"; then
    mode=$(sudo stat -c '%a %U' "$CHANNEL_ENV" 2>/dev/null || echo "?")
    case "$mode" in
        "600 root"|"400 root") ;;
        *) farm_refused="$CHANNEL_ENV must be owned by root with mode 600 (is: $mode)" ;;
    esac
    # Read through sudo (the file is root-only); the value stays in this shell, never in argv or the log.
    if [ -z "$farm_refused" ]; then
        farm_token=$(sudo sed -nE 's/^FARM_STAFF_TOKEN=//p' "$CHANNEL_ENV" | tail -n 1 | tr -d '[:space:]')
        if [ -n "$farm_token" ] && [ "$farm_token" = "$(sudo sed -nE 's/^KTDA_SERVICE_TOKEN=//p' "$CHANNEL_ENV" | tail -n 1 | tr -d '[:space:]')" ]; then
            farm_refused="channel-api's FARM_STAFF_TOKEN is its KTDA_SERVICE_TOKEN; the gateway must carry a farm-only token"; farm_token=""
        fi
    fi
fi
case "$farm_token" in
    "") [ -z "$farm_refused" ] && echo "WARN: no FARM_STAFF_TOKEN in $CHANNEL_ENV (re-run channel-api's provisioning): the Farm pages will say the farm service is not connected" ;;
    dev-service-token-change-me) farm_refused="channel-api has its development service token"; farm_token="" ;;
esac
# Goes into an nginx directive: only token characters, so it cannot end the string or add a directive.
# (Length checked apart: some regex engines cap a {m,n} repeat at 255.)
if [ -n "$farm_token" ] && { ! [[ "$farm_token" =~ ^[A-Za-z0-9._~+/=-]+$ ]] || [ "${#farm_token}" -lt 16 ] || [ "${#farm_token}" -gt 512 ]; }; then
    farm_refused="channel-api's FARM_STAFF_TOKEN is not 16-512 token characters, so an nginx include cannot carry it safely"; farm_token=""
fi
if [ -n "$farm_token" ]; then
    farm_include="proxy_set_header Authorization \"Bearer ${farm_token}\";"
else
    farm_include='proxy_set_header Authorization ""; return 503 '"'"'{"code":"farmNotConfigured","message":"The farm service is not connected to this back office yet: channel-api has no farm staff token on this server."}\n'"'"';'
fi
farm_tmp=$(sudo mktemp /etc/nginx/.ktda-bo-farm-token.XXXXXX)
# printf is a shell builtin: the token is never a process argument.
printf '# Written by provision-ktda-bo-admin.sh. Root-only: it holds a secret.\n%s\n' "$farm_include" | sudo tee "$farm_tmp" >/dev/null
sudo chown root:root "$farm_tmp"
sudo chmod 600 "$farm_tmp"
sudo mv -f "$farm_tmp" "$FARM_TOKEN_CONF"
farm_tmp=""
command -v restorecon >/dev/null 2>&1 && sudo restorecon "$FARM_TOKEN_CONF"
mode=$(sudo stat -c '%a %U' "$FARM_TOKEN_CONF")
[ "$mode" = "600 root" ] || { echo "ERROR: $FARM_TOKEN_CONF must be owned by root with mode 600 (is: $mode)"; exit 1; }
unset farm_token farm_include
if [ -n "$farm_refused" ]; then
    echo "ERROR: $farm_refused. The farm gateway answers 503 farmNotConfigured until this is fixed; the deploy stops here."
    exit 1
fi
echo "    farm gateway include written (root, 600)"

echo "==> Installing site config ($SITE_CONF_DST)"
sudo install -m 0644 "$SITE_CONF_SRC" "$SITE_CONF_DST"

echo "==> Ensuring webroot exists ($WEBROOT)"
sudo mkdir -p "$WEBROOT"

echo "==> Labelling the webroot for nginx (SELinux)"
# /var/www is var_t on this image, not httpd_sys_content_t, so nginx would 403
# reading it. Add a persistent rule and relabel; files synced in later inherit it.
command -v semanage >/dev/null 2>&1 || sudo dnf install -y policycoreutils-python-utils
sudo semanage fcontext -a -t httpd_sys_content_t "${WEBROOT}(/.*)?" 2>/dev/null \
    || sudo semanage fcontext -m -t httpd_sys_content_t "${WEBROOT}(/.*)?"
sudo restorecon -R "$WEBROOT"

echo "==> Allowing nginx to listen on :$PORT (SELinux http_port_t)"
if command -v semanage >/dev/null 2>&1; then
    sudo semanage port -a -t http_port_t -p tcp "$PORT" 2>/dev/null \
        || sudo semanage port -m -t http_port_t -p tcp "$PORT" 2>/dev/null || true
fi

echo "==> Allowing nginx to make outbound connections (SELinux)"
# Without this the proxies to 127.0.0.1:8086 / :8087 fail with 502 and an AVC
# denial in the audit log.
if command -v getsebool >/dev/null 2>&1; then
    if [[ "$(getsebool httpd_can_network_connect | awk '{print $3}')" != "on" ]]; then
        sudo setsebool -P httpd_can_network_connect 1
    else
        echo "    httpd_can_network_connect already on"
    fi
fi

echo "==> Opening :$PORT if firewalld is running"
if systemctl is-active --quiet firewalld; then
    sudo firewall-cmd --permanent --add-port="${PORT}/tcp"
    sudo firewall-cmd --reload
else
    echo "    firewalld inactive — nothing to open at the OS level"
fi

echo "==> Validating and enabling nginx"
sudo nginx -t
sudo systemctl enable --now nginx

echo "==> Provisioning complete: KTDA Back Office under /admin/ on :$PORT"
