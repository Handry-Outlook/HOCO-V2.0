#!/bin/bash
# Looks for new ensemble runs every few minutes and puts the files on the branch new-year-data, as one commit.
#   watch.sh DATA PUSH_URL SECONDS
# It ends after SECONDS, or when New Year is over (END, UTC). All of it is in one function, because the update of the code below
# may replace this file while it runs.
main() {
  local data=$1 url=$2 last=$((SECONDS + $3)) wait=${WAIT:-300} end=${END:-2027010400} build=${BUILD:-python scripts/new-year/build.py} snow=${SNOW:-python scripts/new-year/finesnow.py} arome=${AROME:-python scripts/snow-draw/arome.py}
  put() {
    [ -f "$data/latest.json" ] || { echo "::warning::No ensemble could be read."; return; }
    git -C "$data" add -A
    git -C "$data" diff --cached --quiet && return
    git -C "$data" checkout -q --orphan next && git -C "$data" commit -q -m "New Year low: newest runs" && git -C "$data" branch -M fresh || return
    for i in 1 2 3; do git -C "$data" push -q -f "$url" fresh:new-year-data && { echo "$(date -u +%H:%M) published"; return; }; sleep 5; done
    echo "::warning::The files could not be pushed; the next round tries again."
    git -C "$data" update-ref -d HEAD          # so that the next round sees them as new
  }
  while [ "$(date -u +%Y%m%d%H)" -lt "$end" ]; do
    git fetch -q --depth 1 origin main && git reset -q --hard FETCH_HEAD || echo "::warning::The newest code could not be read."
    # one at a time, so that a centre that is slow or down does not hold up the others; AIGEFS takes minutes, because NOAA limits requests
    for id in ifs aifs mogreps gefs icon geps aigefs; do
      timeout 900 $build "$data" --only $id || echo "::warning::The build of $id failed."
      put
    done
    # the 1 km snow maps; the members stay beside the data, not on the branch
    timeout 1200 $snow "$data" "$data-members" || echo "::warning::The build of the snow maps failed."
    put
    # the runs of AROME for the drawing page v3/snow-draw.html
    timeout 600 $arome "$data" || echo "::warning::The runs of AROME could not be read."
    put
    [ $SECONDS -ge $last ] && break
    sleep "$wait"
  done
}
main "$@"; exit
