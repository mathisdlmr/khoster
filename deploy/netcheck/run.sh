#!/bin/sh
# Runs the network isolation check now and prints its result (needs kubectl on the homelab).
set -eu
job="netcheck-manual-$(date +%s)"
kubectl -n tenant-netchecka create job "$job" --from=cronjob/netcheck >/dev/null
for _ in $(seq 60); do
  done=$(kubectl -n tenant-netchecka get "job/$job" -o jsonpath='{.status.succeeded}{.status.failed}')
  [ -n "$done" ] && break
  sleep 5
done
kubectl -n tenant-netchecka logs "job/$job"
status=$(kubectl -n tenant-netchecka get "job/$job" -o jsonpath='{.status.succeeded}')
kubectl -n tenant-netchecka delete job "$job" >/dev/null
[ "$status" = 1 ]
