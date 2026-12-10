#!/usr/bin/env bash
# PiDog（Raspberry Pi）を起動する。
#
#   ./start.sh                               pidog.env の接続先で起動する
#   ./start.sh http://<PC名>.local:8000       接続先を引数で指定する（pidog.env より優先）
#   ./start.sh --dry-run                     git pull と起動を行わず、接続確認と起動コマンドの表示だけ行う
#   ./start.sh --no-pull                     git pull を行わない
#   ./start.sh --skip-check                  サーバへの接続確認を行わない
#
# 接続先の決まり方（上が優先）: 引数 > 環境変数 PIDOG_EVENT_API_BASE_URL > pidog.env
# 既定値は持たない（PCの名前をリポジトリに書かないため）。未指定ならエラーで止まる。
#
# 行うこと:
#   1. git pull（失敗しても警告だけで続ける）
#   2. 接続先のサーバへ GET /event が届くか確認（届かなければ原因を表示して止まる）
#   3. sudo に環境変数を渡して main.py を起動
#
# pidog.env は pidog.env.example をコピーして作る（Git管理外）。

set -u

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR" || exit 1

do_pull=1
do_check=1
dry_run=0
arg_url=""

usage() {
    sed -n '2,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

for arg in "$@"; do
    case "$arg" in
        --no-pull) do_pull=0 ;;
        --skip-check) do_check=0 ;;
        --dry-run) dry_run=1 ;;
        -h|--help) usage; exit 0 ;;
        -*) echo "[!!] 不明なオプション: $arg" >&2; usage >&2; exit 2 ;;
        *)
            if [ -n "$arg_url" ]; then
                echo "[!!] 接続先は1つだけ指定してください: $arg_url と $arg" >&2
                exit 2
            fi
            arg_url="$arg"
            ;;
    esac
done

# --- 設定の読み込み（環境変数 > pidog.env。引数は後で上書き）-----------------------
# 呼び出し時の環境変数を、pidog.env で上書きされないように保存しておく
env_url="${PIDOG_EVENT_API_BASE_URL-}"
env_events0="${PIDOG_IDLING_EVENTS_LEVEL0-}"
env_events1="${PIDOG_IDLING_EVENTS_LEVEL1-}"
env_events2="${PIDOG_IDLING_EVENTS_LEVEL2-}"

if [ -f "$DIR/pidog.env" ]; then
    set -a
    # shellcheck disable=SC1091
    . "$DIR/pidog.env"
    set +a
    echo "[OK] 設定: $DIR/pidog.env"
else
    echo "[..] pidog.env がありません（pidog.env.example をコピーして作れます）"
fi

[ -n "$env_url" ] && PIDOG_EVENT_API_BASE_URL="$env_url"
[ -n "$env_events0" ] && PIDOG_IDLING_EVENTS_LEVEL0="$env_events0"
[ -n "$env_events1" ] && PIDOG_IDLING_EVENTS_LEVEL1="$env_events1"
[ -n "$env_events2" ] && PIDOG_IDLING_EVENTS_LEVEL2="$env_events2"
[ -n "$arg_url" ] && PIDOG_EVENT_API_BASE_URL="$arg_url"

url="${PIDOG_EVENT_API_BASE_URL-}"
if [ -z "$url" ]; then
    cat >&2 <<'EOF'
[!!] 接続先（PIDOG_EVENT_API_BASE_URL）が決まっていません。次のどれかで指定してください。
     1. cp pidog.env.example pidog.env を実行して、pidog.env に書く
     2. ./start.sh http://<PC名>.local:8000
     3. PIDOG_EVENT_API_BASE_URL=http://<PC名>.local:8000 ./start.sh
EOF
    exit 1
fi
# 末尾のスラッシュは取る
url="${url%/}"

# --- 1. git pull ---------------------------------------------------------------
if [ "$do_pull" -eq 1 ]; then
    if [ "$dry_run" -eq 1 ]; then
        echo "[DRY] git pull --ff-only を実行します"
    else
        echo "[..] git pull"
        if git -C "$DIR" pull --ff-only; then
            echo "[OK] git pull 済み"
        else
            echo "[!!] git pull に失敗しました。今ある手元のコードで続けます。" >&2
        fi
    fi
fi

# --- 2. 接続確認 -----------------------------------------------------------------
if [ "$do_check" -eq 1 ]; then
    # 読み取りだけなので、--dry-run でも実行する
    echo "[..] 接続確認: $url/event"
    PYTHONIOENCODING=utf-8 python3 - "$url" <<'PY'
import socket
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import urlopen

url = sys.argv[1]
try:
    host = urlsplit(url).hostname
except ValueError:
    host = None
if not host:
    print(f"[!!] 接続先のURLが正しくありません: {url}")
    sys.exit(1)

try:
    socket.getaddrinfo(host, None)
except socket.gaierror as error:
    print(f"[!!] 名前 {host} を引けません: {error}")
    print("     PCが同じネットワークにいるか、PC名が合っているか、確認してください。")
    print("     .local が引けない場合は、PCのIPアドレスで指定できます（http://<IP>:8000）。")
    sys.exit(1)

try:
    with urlopen(url + "/event", timeout=3) as response:
        body = response.read(200).decode("utf-8", "replace")
        print(f"[OK] サーバに届きました（HTTP {response.status}）: {body.strip()}")
except HTTPError as error:
    print(f"[!!] サーバには届きましたが、HTTP {error.code} が返りました。")
    print("     接続先のポートがサーバのものか、確認してください。")
    sys.exit(1)
except (URLError, TimeoutError, OSError) as error:
    reason = getattr(error, "reason", error)
    print(f"[!!] サーバに届きません: {reason}")
    print("     次を確認してください。")
    print("       ・PCでサーバ（start.ps1）が起動しているか")
    print("       ・PCのファイアウォール（ネットワークが「プライベート」か）")
    print("       ・ポート番号（既定は8000）")
    sys.exit(1)
PY
    status=$?
    if [ "$status" -ne 0 ]; then
        echo "     確認を飛ばして起動するときは --skip-check を付けてください。" >&2
        exit 1
    fi
fi

# --- 3. 起動 -----------------------------------------------------------------------
# sudo は環境変数を引き継がないので、コマンドへ直接渡す
cmd=(sudo "PIDOG_EVENT_API_BASE_URL=$url")
for name in PIDOG_IDLING_EVENTS_LEVEL0 PIDOG_IDLING_EVENTS_LEVEL1 PIDOG_IDLING_EVENTS_LEVEL2; do
    if [ -n "${!name-}" ]; then
        cmd+=("$name=${!name}")
    fi
done
# 廃止した変数が残っていたら、そのまま渡して main.py に警告を出させる
if [ -n "${PIDOG_IDLING_INTERVAL_SECONDS-}" ]; then
    cmd+=("PIDOG_IDLING_INTERVAL_SECONDS=$PIDOG_IDLING_INTERVAL_SECONDS")
fi
cmd+=(python3 main.py)

if [ "$dry_run" -eq 1 ]; then
    echo "[DRY] 起動コマンド: ${cmd[*]}"
    echo "[DRY] --dry-run のため、起動しません"
    exit 0
fi

echo "[..] 起動: ${cmd[*]}"
exec "${cmd[@]}"
