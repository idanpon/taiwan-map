#!/bin/bash
# Called by the per-instance systemd timer. Only encrypted exports survive.
set -euo pipefail
umask 077
case "${1:-}" in
  test) user=taiwan-map-test; release=/opt/taiwan-map-test/current
        db=/var/lib/taiwan-map-test/trip/database.sqlite
        host=taiwan-test.proektiki.rest ;;
  prod) user=taiwan-map; release=/opt/taiwan-map
        db=/var/lib/taiwan-map/taiwan.sqlite
        host=taiwan.proektiki.rest ;;
  *) exit 64 ;;
esac
systemctl is-active --quiet "$user.service"
root=/var/backups/taiwan-map-encrypted
out="$root/$1"
install -d -m 0700 "$root" "$out"
exec 9>"$out/.lock"
flock -n 9
node=/opt/taiwan-node/bin/node
release=$(readlink -e "$release")
revision=$(cat "$release/.revision")
[[ "$revision" =~ ^[0-9a-f]{40}$ ]]
state=$(dirname "$db")
[[ -s "$db" && -d "$state/documents" && -f "/etc/$user.env" ]]
work=$(mktemp -d /var/backups/.taiwan-map-snapshot.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
# Allow only this service to create the temporary SQLite/document bundle.
chmod 0711 "$work"
install -d -m 0700 -o "$user" -g "$user" "$work/state"
# Use the service account for SQLite (including its WAL) and document validation.
(
 cd "$work/state"
 runuser -u "$user" -- "$node" "$release/server/document-backup.mjs" backup "$db" "$state/documents" bundle
 runuser -u "$user" -- "$node" "$release/server/document-backup.mjs" restore bundle restored
)
install -m 0600 "/etc/$user.env" "$work/service.env"
install -m 0600 "/etc/systemd/system/$user.service" "$work/app.service"
if [[ $1 == test ]]; then install -m 0600 "/etc/$user.access" "$work/test.access"; fi
install -m 0600 "/etc/caddy/taiwan-map/$host.caddy" "$work/site.caddy"
printf '%s\n' "$revision" > "$work/REVISION"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
name="$1-$stamp-${revision:0:12}.cms"
cd "$work"
test ! -s state/bundle/database.sqlite-wal
files=(state/bundle/database.sqlite state/bundle/manifest.json state/bundle/documents service.env app.service site.caddy REVISION)
if [[ $1 == test ]]; then files+=(test.access); fi
tar -czf - "${files[@]}" | openssl cms -encrypt -binary -outform DER -aes-256-gcm \
 -recip /etc/taiwan-map-backup.crt -keyopt rsa_padding_mode:oaep -keyopt rsa_oaep_md:sha256 -out encrypted
test -s encrypted
test ! -e "$out/$name"
mv -T encrypted "$out/$name"
cd "$out"
sha256sum "$name" > "$work/digest"
mv -T "$work/digest" "$name.sha256"
# Only prune named exports older than 14 days after a success. Keep at least 8.
mapfile -t old < <(find . -maxdepth 1 -type f -name "$1-????????T??????Z-????????????.cms" -printf '%f\n' | sort -r | tail -n +9)
for file in "${old[@]}"; do
 [[ "$file" =~ ^(test|prod)-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}\.cms$ ]] || continue
 if [[ $(stat -c %Y "$file") -lt $(date -u -d '14 days ago' +%s) ]]; then
   rm -f -- "$file.sha256" "$file"
 fi
done
printf 'Verified %s bytes=%s\n' "$name" "$(stat -c %s "$name")"
