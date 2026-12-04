#!/bin/bash
# Database backups for staging, run inside the `backup` container (mysql:8.0 image).
#   backup.sh             every night at 02:00 UTC, keeps the last 14 nightly dumps in /backups
#   backup.sh once        one dump now, counted with the nightly ones (CI smoke test, by hand)
#   backup.sh predeploy   one dump just before a deploy's migrations (deploy.sh), named
#                         predeploy-*.sql.gz and kept apart (last 5), so frequent deploys never
#                         push out the nightly dumps
#   backup.sh prerestore  one dump just before restore.sh replaces the database (last 5), so a
#                         restore of the wrong file can itself be undone
# A dump counts only if mysqldump succeeded AND wrote its "Dump completed" trailer; otherwise
# the partial file is deleted and the error is logged, so a bad dump never pushes out good ones.
set -euo pipefail

dump() {
  local prefix="$1" keep="$2" file
  file="/backups/${prefix}-$(date -u +%Y%m%d-%H%M%S).sql.gz"
  if mysqldump -h mysql -u bovann --single-transaction --routines --no-tablespaces bovann \
    | gzip > "${file}.tmp" \
    && gzip -t "${file}.tmp" \
    && gzip -dc "${file}.tmp" | tail -n 1 | grep -q 'Dump completed'; then
    mv "${file}.tmp" "${file}"
    echo "backup ok ${file} ($(du -h "${file}" | cut -f1))"
  else
    rm -f "${file}.tmp"
    echo "backup FAILED at $(date -u +%FT%TZ)" >&2
    return 1
  fi
  # Keep the newest $keep dumps of this kind.
  find /backups -maxdepth 1 -name "${prefix}-*.sql.gz" -printf '%T@ %p\n' \
    | sort -rn | tail -n +$((keep + 1)) | cut -d' ' -f2- | xargs -r rm -f
}

case "${1:-}" in
  once)
    dump bovann 14
    exit
    ;;
  predeploy)
    dump predeploy 5
    exit
    ;;
  prerestore)
    dump prerestore 5
    exit
    ;;
esac

while true; do
  now="$(date -u +%s)"
  next="$(date -u -d 'today 02:00' +%s)"
  [ "${next}" -gt "${now}" ] || next="$(date -u -d 'tomorrow 02:00' +%s)"
  sleep $((next - now))
  dump bovann 14 || true # logged above; try again the next night
done
