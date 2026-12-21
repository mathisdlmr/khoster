#!/bin/sh
# Runs in tenant-netchecka, under the tenant-isolation policy built by the operator. Exits 1 when a
# forbidden target answers, or when a control fails: a timeout only proves isolation if the name
# resolves (a ready pod behind it) and an allowed connection does go through.
fail=0
say() { echo "$1"; }

resolves() {
  if nslookup "$1" >/dev/null 2>&1; then return 0; fi
  say "BROKEN  $1 does not resolve: the check proves nothing for it"
  fail=1
  return 1
}

# Control: DNS and the Internet are allowed. If this fails, every "blocked" below is meaningless.
if resolves one.one.one.one && nc -z -w 5 one.one.one.one 443; then
  say "ok      Internet reachable (control)"
else
  say "BROKEN  Internet unreachable: no egress at all, the check proves nothing"
  exit 1
fi

blocked() { # host port label
  case "$1" in *[a-z]*) resolves "$1" || return ;; esac
  if nc -z -w 3 "$1" "$2" 2>/dev/null; then
    say "FAIL    $3 reachable ($1:$2)"
    fail=1
  else
    say "ok      $3 blocked"
  fi
}

# Headless Service: it resolves only while the listener pod of tenant-netcheckb is ready.
blocked listener.tenant-netcheckb.svc.cluster.local 8080 "another tenant"
blocked khoster-api.khoster.svc.cluster.local 80 "Khoster API"
blocked khoster-api.khoster.svc.cluster.local 9464 "API metrics"
blocked khoster-worker-metrics.khoster.svc.cluster.local 9464 "worker metrics"
blocked khoster-operator-metrics.khoster.svc.cluster.local 8080 "operator metrics"
blocked khoster-web.khoster.svc.cluster.local 80 "dashboard (in-cluster)"
blocked khoster-db-rw.khoster.svc.cluster.local 5432 "Postgres"
blocked khoster-redis.khoster.svc.cluster.local 6379 "Redis"
blocked khoster-redisinsight.khoster.svc.cluster.local 80 "RedisInsight"
blocked khoster-pgadmin.khoster.svc.cluster.local 80 "pgAdmin"
blocked kube-prometheus-stack-prometheus.monitoring.svc.cluster.local 9090 "Prometheus"
blocked loki.monitoring.svc.cluster.local 3100 "Loki"
blocked alloy.monitoring.svc.cluster.local 4318 "Alloy"
blocked kubernetes.default.svc.cluster.local 443 "Kubernetes API"
blocked "$HOST_IP" 10250 "kubelet of the node (LAN)"
for target in $EXTRA_TARGETS; do
  blocked "$(echo "$target" | cut -d: -f1)" "$(echo "$target" | cut -d: -f2)" "$(echo "$target" | cut -d: -f3-)"
done

[ "$fail" = 0 ] && say "Network isolation holds." || say "Network isolation check FAILED."
exit "$fail"
