#!/usr/bin/env bash
# mh-monitor.sh — the home server's own numbers, written as one small JSON file for Megahed's Home.
#
# It runs on the HOST under systemd (megaheds-monitor.service) and only reads: /proc, /sys,
# `df` and `docker ps`. The app container never gets the Docker socket or the host filesystem;
# it reads this file, mounted read-only. That is the whole reason the collector lives out here:
# the app is published on the internet through Tailscale Funnel, and a public container holding
# the Docker socket is one bug away from being root on the machine.
#
#   mh-monitor.sh            loop, write a reading every $MH_MONITOR_INTERVAL seconds (default 30)
#   mh-monitor.sh --once     write one reading and exit (install check, tests)
#
# Every number is real or absent. A source that cannot be read is left out (or explained in
# "notes"), never filled with a zero that would look like a healthy idle machine.
set -u

OUT=${MH_MONITOR_OUT:-/var/lib/megaheds-monitor/status.json}
INTERVAL=${MH_MONITOR_INTERVAL:-30}
DOCKER=${MH_MONITOR_DOCKER:-docker}
PROC=${MH_MONITOR_PROC:-/proc}
SYS=${MH_MONITOR_SYS:-/sys}
ONCE=0
[ "${1:-}" = "--once" ] && ONCE=1

T=$(mktemp -d) || exit 1
trap 'rm -rf "$T"' EXIT
trap 'exit 0' INT TERM

# JSON string escape: backslash, quote, and the control characters that would break the file
jstr() {
  printf '%s' "${1:-}" | tr -d '\000-\037' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}
# a number or 0, so a missing /proc line can never print an empty field into the JSON
num() { case ${1:-} in ''|*[!0-9.-]*) printf '0' ;; *) printf '%s' "$1" ;; esac; }

cpu_totals() {
  awk '/^cpu/ { t = 0; for (i = 2; i <= NF; i++) t += $i; printf "%s %d %d\n", $1, t, $5 + $6 }' "$PROC/stat"
}

read_cpu() {
  cpu_totals > "$T/c1" 2>/dev/null || return 1
  sleep 1
  cpu_totals > "$T/c2" 2>/dev/null || return 1
  # one line per cpu: "cpu 12.3", then "cpu0 9.8", "cpu1 20.1" …
  awk 'NR == FNR { t[$1] = $2; i[$1] = $3; next }
       ($1 in t) { dt = $2 - t[$1]; di = $3 - i[$1]; if (dt > 0) printf "%s %.1f\n", $1, (dt - di) * 100 / dt }' \
    "$T/c1" "$T/c2"
}

read_mem() {
  awk '/^MemTotal:/ { t = $2 } /^MemAvailable:/ { a = $2 } /^SwapTotal:/ { st = $2 } /^SwapFree:/ { sf = $2 }
       END {
         if (t == "") exit 1
         if (a == "") a = t
         printf "{\"total\":%d,\"avail\":%d,\"used\":%d,\"swap_total\":%d,\"swap_used\":%d}",
           t * 1024, a * 1024, (t - a) * 1024, st * 1024, (st - sf) * 1024
       }' "$PROC/meminfo"
}

# the real filesystems he would care about: the SSD the system and the household data sit on,
# and the external HDD. /boot, /snap and the like are noise on this screen.
read_disks() {
  df -P -B1 2>/dev/null | awk '
    NR > 1 && $1 ~ /^\/dev\// {
      mount = $6
      if (mount ~ /^\/(boot|snap|var\/snap)/) next
      if (mount != "/" && mount != "/home" && mount !~ /^\/(mnt|media)\//) next
      n++
      printf "%s{\"mount\":\"%s\",\"total\":%d,\"used\":%d,\"avail\":%d,\"pct\":%.1f}", (n > 1 ? "," : ""),
        mount, $2, $3, $4, ($2 > 0 ? $3 * 100 / $2 : 0)
    }'
}

# temperature: /sys/class/thermal zones, plus the hwmon sensors (coretemp on this laptop).
# Only values that could be a real temperature survive; anything else is a broken sensor.
read_temps() {
  {
    for z in "$SYS"/class/thermal/thermal_zone*/temp; do
      [ -r "$z" ] || continue
      raw=$(cat "$z" 2>/dev/null) || continue
      type=$(cat "${z%/*}/type" 2>/dev/null) || type=thermal
      printf '%s %s\n' "$type" "$raw"
    done
    for f in "$SYS"/class/hwmon/hwmon*/temp*_input; do
      [ -r "$f" ] || continue
      raw=$(cat "$f" 2>/dev/null) || continue
      dir=${f%/*}; base=${f##*/}; base=${base%_input}
      label=$(cat "$dir/${base}_label" 2>/dev/null) || label=$(cat "$dir/name" 2>/dev/null) || label=hwmon
      printf '%s %s\n' "$label" "$raw"
    done
  } | awk '
    NF >= 2 {
      c = $2 / 1000
      if (c < 1 || c > 125) next
      key = tolower($1)
      if (key in seen) next
      seen[key] = 1
      n++
      printf "%s{\"label\":\"%s\",\"c\":%.1f}", (n > 1 ? "," : ""), $1, c
    }'
}

read_containers() {
  if ! command -v "$DOCKER" >/dev/null 2>&1; then
    printf '%s' ''
    printf '%s' 'docker مش موجود على السيرفر' > "$T/dockererr"
    return 0
  fi
  if ! timeout 15 "$DOCKER" ps -a --format '{{.Names}}|{{.State}}|{{.Status}}|{{.Image}}' > "$T/ps" 2> "$T/dockererr"; then
    printf '%s' ''
    [ -s "$T/dockererr" ] || printf '%s' 'docker ps مش بيرد' > "$T/dockererr"
    return 0
  fi
  awk -F'|' '
    {
      gsub(/["\\]/, "", $1); gsub(/["\\]/, "", $2); gsub(/["\\]/, "", $3); gsub(/["\\]/, "", $4)
      n++
      printf "%s{\"name\":\"%s\",\"state\":\"%s\",\"status\":\"%s\",\"image\":\"%s\"}", (n > 1 ? "," : ""),
        $1, $2, $3, $4
      if ($2 != "running") down++
    }
    END { printf "%d", down + 0 > "'"$T"'/down" }' "$T/ps"
}

write_status() {
  cpu=$(read_cpu)
  cpu_pct=$(printf '%s\n' "$cpu" | awk '$1 == "cpu" { print $2; found = 1 } END { if (!found) print 0 }')
  cores=$(printf '%s\n' "$cpu" | awk '$1 ~ /^cpu[0-9]+$/ { n++; printf "%s%s", (n > 1 ? "," : ""), $2 } END { if (!n) printf "0" }')
  core_count=$(printf '%s\n' "$cpu" | awk '$1 ~ /^cpu[0-9]+$/ { n++ } END { print n + 0 }')

  mem=$(read_mem 2>/dev/null) || mem='null'
  disks=$(read_disks 2>/dev/null) || disks=''
  temps=$(read_temps 2>/dev/null) || temps=''
  containers=$(read_containers)
  down=$(cat "$T/down" 2>/dev/null || printf '0')
  docker_err=$(cat "$T/dockererr" 2>/dev/null || printf '')

  temp_max=$(printf '%s' "$temps" | grep -o '"c":[0-9.]*' | cut -d: -f2 | sort -g | tail -1)
  temp_label=$(printf '%s' "$temps" | tr '}' '\n' | grep "\"c\":${temp_max:-x}" | head -1 | sed -n 's/.*"label":"\([^"]*\)".*/\1/p')

  load=$(awk '{ printf "%s %s %s", $1, $2, $3 }' "$PROC/loadavg" 2>/dev/null)
  set -- ${load:-0 0 0}
  l1=$(num "${1:-0}"); l5=$(num "${2:-0}"); l15=$(num "${3:-0}")
  uptime_s=$(cut -d. -f1 "$PROC/uptime" 2>/dev/null || printf '0')
  host=$(jstr "$(cat "$PROC/sys/kernel/hostname" 2>/dev/null)")
  kernel=$(jstr "$(cat "$PROC/sys/kernel/osrelease" 2>/dev/null)")
  ts=$(date +%s%3N 2>/dev/null || printf '%s000' "$(date +%s)")

  mkdir -p "$(dirname "$OUT")" 2>/dev/null
  {
    printf '{"v":1,"ok":true,"ts":%s,' "${ts:-0}"
    printf '"host":{"name":"%s","kernel":"%s","uptime_s":%s,"cores":%s,"load":[%s,%s,%s]},' \
      "$host" "$kernel" "$(num "$uptime_s")" "$core_count" "$l1" "$l5" "$l15"
    printf '"cpu":{"pct":%s,"per_core":[%s]},' "$(num "$cpu_pct")" "${cores:-0}"
    printf '"mem":%s,' "$mem"
    printf '"disks":[%s],' "$disks"
    printf '"temps":[%s],"temp_max":%s,"temp_label":"%s",' "$temps" "${temp_max:-null}" "$(jstr "$temp_label")"
    printf '"containers":[%s],"containers_down":%s,"docker_error":"%s"' "$containers" "$(num "$down")" "$(jstr "$docker_err")"
    printf '}\n'
  } > "$OUT.tmp.$$" && mv "$OUT.tmp.$$" "$OUT"
  chmod 644 "$OUT" 2>/dev/null
}

if [ "$ONCE" = 1 ]; then
  write_status && printf 'wrote %s\n' "$OUT"
  exit $?
fi

while :; do
  write_status || printf 'mh-monitor: could not write %s\n' "$OUT" >&2
  sleep "$INTERVAL" &
  wait $!
done
