# usage: ship.sh "message"  — commit, rebase onto the newest main, push, and prove that GitHub has it
cd /tmp/ag && git add -A v3-next && git commit -qm "$1"; git fetch -q && git rebase origin/main 2>&1 | tail -1; git push origin HEAD:main 2>&1 | grep -v "moved\|new location\|github.com" ; git fetch -q; [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] && echo "PUSHED $(git log --oneline -1)" || echo "NOT PUSHED"
sleep 80; gh run list -R Handry-Outlook/HOCO-V2.0 -L 1
