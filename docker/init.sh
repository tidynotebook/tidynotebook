#!/bin/sh
# First start of one installation of deploy/compose.yaml. The `init` service
# runs this as root before PostgreSQL and the application start.
#
# It writes each missing secret file into the secrets folder and never
# replaces a file that exists, so a later start keeps the passwords that the
# database already holds. It also gives the storage folder to the user of the
# image, because Docker makes a missing bind folder as root.
#
# The files and their names are those of tools/ops/create-secrets.sh, so the
# backup and restore scripts read them as they read a secrets folder of
# docker-compose.yml. No value is printed.
set -eu

. "$(dirname "$0")/legacy-environment.sh"
adopt_legacy_environment

secrets=/secrets
storage="${TIDYNOTEBOOK_STORAGE_ROOT:-/var/lib/notesapp}"
database="${POSTGRES_DB:-tidynotebook}"
app_uid=10001
# The postgres user of the official Debian PostgreSQL image. PostgreSQL reads
# its password file again as this user each time it starts.
postgres_uid=999

fail() {
  printf 'Tidy Notebook init: %s\n' "$1" >&2
  exit 1
}

[ "$(id -u)" = 0 ] || fail 'run this command as root. Only root can give the files to the users of the two containers.'

random_hex() {
  od -An -vtx1 -N"$1" /dev/urandom | tr -d ' \n'
}

umask 077
mkdir -p "$secrets" "$storage"
# PostgreSQL must reach its own file, so the folder lets every user pass
# through it but not list it. Each file keeps its own owner and mode.
chown 0:0 "$secrets"
chmod 711 "$secrets"

staging="$(mktemp -d "$secrets/.init.XXXXXX")"
trap 'rm -rf "$staging"' EXIT

stage() {
  printf '%s\n' "$2" > "$staging/$1"
}

database_files='postgres_password migration_database_url runtime_database_password auth_database_password runtime_database_url auth_database_url'
present=0
total=0
for name in $database_files; do
  total=$((total + 1))
  [ -e "$secrets/$name" ] && present=$((present + 1))
done

if [ "$present" = 0 ]; then
  # A hexadecimal password needs no escape inside a database URL.
  postgres_password="$(random_hex 24)"
  runtime_password="$(random_hex 24)"
  auth_password="$(random_hex 24)"
  stage postgres_password "$postgres_password"
  stage migration_database_url "postgres://postgres:$postgres_password@postgres:5432/$database"
  stage runtime_database_password "$runtime_password"
  stage auth_database_password "$auth_password"
  stage runtime_database_url "postgres://notesapp_app:$runtime_password@postgres:5432/$database"
  stage auth_database_url "postgres://notesapp_auth:$auth_password@postgres:5432/$database"
  printf '%s\n' 'Tidy Notebook init: wrote new database passwords.'
elif [ "$present" != "$total" ]; then
  # A new password for one role would not match the one that the database
  # holds, so a partial set is never completed here.
  fail "$secrets holds $present of the $total database secret files. Restore the missing files from your backup."
fi

[ -e "$secrets/auth_secret" ] || stage auth_secret "$(random_hex 32)"
[ -e "$secrets/backup_key" ] || stage backup_key "$(head -c 48 /dev/urandom | base64 -w0)"
[ -e "$secrets/installation_id" ] || stage installation_id "$(cat /proc/sys/kernel/random/uuid)"
# The one-time code of the first account. The server prints it while no
# account exists, and ignores it after the first account exists.
[ -e "$secrets/setup_code" ] || stage setup_code "$(random_hex 16)"

for file in "$staging"/*; do
  [ -e "$file" ] || continue
  mv "$file" "$secrets/"
done

for name in $database_files auth_secret backup_key installation_id setup_code; do
  if [ "$name" = postgres_password ]; then
    chown "$postgres_uid:$postgres_uid" "$secrets/$name"
    chmod 400 "$secrets/$name"
  else
    chown "$app_uid:$app_uid" "$secrets/$name"
    chmod 600 "$secrets/$name"
  fi
done

if [ "$(stat -c %u "$storage")" != "$app_uid" ]; then
  chown "$app_uid:$app_uid" "$storage"
  chmod 750 "$storage"
fi

printf '%s\n' 'Tidy Notebook init: the secrets and the storage folder are ready.'
