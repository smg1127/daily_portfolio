# -*- coding: utf-8 -*-
"""국내/미국 ETF 일반종가(분배금 미반영)를 docs/data/kr.json, us.json 으로 저장한다.
  python scripts/build_data.py --market kr          # 국내 (이전 데이터가 이어지면 시세 1회 호출로 끝)
  python scripts/build_data.py --market kr --full   # 국내 일봉 전체 다시 받기
  python scripts/build_data.py --market us          # 미국 (새 종가가 없으면 건너뜀, --full 이면 무조건)
보유 종목 정보는 여기서 다루지 않는다(브라우저에만 저장).
"""
import argparse, datetime as dt, json, os, re, sys, time
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo
import requests

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "docs", "data")
KST, NY = ZoneInfo("Asia/Seoul"), ZoneInfo("America/New_York")
H = {"User-Agent": "Mozilla/5.0"}
KEEP = 60  # 저장할 거래일 수

def get(url, **kw):
    for i in range(3):
        try:
            r = requests.get(url, headers=H, timeout=20, **kw)
            if r.status_code == 200:
                return r
        except requests.RequestException:
            pass
        time.sleep(2 * (i + 1))
    raise RuntimeError("조회 실패: " + url)

def load(name):
    try:
        with open(os.path.join(OUT, name), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None

def save(name, meta, etf):
    """종목당 한 줄로 저장(커밋 용량 절약)"""
    head = json.dumps(meta, ensure_ascii=False)[:-1]
    body = ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in sorted(etf.items()))
    os.makedirs(OUT, exist_ok=True)
    old = load(name)
    if old and old.get("etf") == etf and all(old.get(k) == v for k, v in meta.items() if k != "generated_at"):
        print(f"[{name}] 바뀐 값 없음")   # 같으면 다시 쓰지 않는다(불필요한 커밋·배포 방지)
        return
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        f.write(head + ',"etf":{\n' + body + "\n}}\n")

# ---------------- 국내 (네이버 금융) ----------------
def kr_daily(code):
    try:
        t = get(f"https://fchart.stock.naver.com/sise.nhn?symbol={code}&timeframe=day&count={KEEP}&requestType=0").text
    except RuntimeError:
        return {}
    return {f"{d[:4]}-{d[4:6]}-{d[6:]}": float(c)
            for d, c in re.findall(r'data="(\d{8})\|[^|]*\|[^|]*\|[^|]*\|([\d.]+)', t)}

def build_kr(full):
    now = dt.datetime.now(KST)
    r = get("https://finance.naver.com/api/sise/etfItemList.nhn")
    r.encoding = "euc-kr"
    items = r.json()["result"]["etfItemList"]
    ref = sorted(kr_daily("069500"))  # KODEX 200 으로 거래일 판단
    if not items or len(ref) < 2:
        raise RuntimeError("국내 시세를 받지 못했습니다")
    dates = ref[-KEEP:]
    last = dates[-1]
    today = now.date().isoformat()
    intraday = last == today and now.time() < dt.time(15, 35)   # 15:35 이후 실행분이 확정 종가
    old = load("kr.json")
    reusable = (not full and old and old.get("dates") and dates[-2] in old["dates"]
                and not (old.get("intraday") and old["dates"][-1] != last))  # 지난 장중 값은 종가로 쓰지 않는다
    hist = {}
    if reusable:
        for c, v in old["etf"].items():
            hist[c] = {d: p for d, p in zip(old["dates"], v["c"]) if p is not None}
    need = [i["itemcode"] for i in items if i["itemcode"] not in hist]
    with ThreadPoolExecutor(8) as ex:
        hist.update(zip(need, ex.map(kr_daily, need)))
    etf = {}
    for i in items:
        c, h = i["itemcode"], hist.get(i["itemcode"], {})
        if i.get("nowVal"):
            h[last] = float(i["nowVal"])  # 최신일은 실시간 목록 값(장 마감 후 = 정규장 종가)
        etf[c] = {"n": i["itemname"], "c": [h.get(d) for d in dates]}
    save("kr.json", {"generated_at": now.isoformat(timespec="seconds"), "intraday": intraday, "dates": dates}, etf)
    print(f"[국내] {len(etf)}종목, 최신 {last}{' (장중)' if intraday else ''}, 새로 받은 일봉 {len(need)}")

# ---------------- 미국 (야후 파이낸스) ----------------
def us_chart(sym):
    """정규장 종가(분배금 미반영). 아직 끝나지 않은 당일 일봉은 버린다"""
    try:
        j = get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}",
                params={"range": "3mo", "interval": "1d"}).json()["chart"]["result"][0]
        off = j["meta"].get("gmtoffset", 0)
        now = dt.datetime.now(NY)
        out = {}
        for t, c in zip(j["timestamp"], j["indicators"]["quote"][0]["close"]):
            d = dt.datetime.fromtimestamp(t + off, dt.timezone.utc).date()
            if c is None or (d == now.date() and now.time() < dt.time(16, 10)):
                continue
            out[d.isoformat()] = round(c, 4)
        return out
    except Exception:
        return {}

def us_list():
    lines = get("https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt").text.splitlines()
    head = lines[0].split("|")
    out = {}
    for ln in lines[1:]:
        r = dict(zip(head, ln.split("|")))
        if r.get("ETF") == "Y" and r.get("Test Issue") == "N" and not re.search(r"[$^ ]", r["Symbol"]):
            out[r["Symbol"].replace(".", "-")] = r["Security Name"]
    return out

def build_us(full):
    spy = us_chart("SPY")
    if not spy:
        raise RuntimeError("야후 접속 실패")
    dates = sorted(spy)[-KEEP:]
    old = load("us.json")
    if not full and old and old.get("complete") and set(dates[-5:]) <= set(old["dates"]):
        print(f"[미국] 이미 최신({old['dates'][-1]})")
        return
    names = us_list()
    with ThreadPoolExecutor(8) as ex:
        hist = dict(zip(names, ex.map(us_chart, names)))
    # 야후가 어떤 날짜를 잠깐 빠뜨려도, 이미 받아 둔 종가는 지우지 않는다
    if old:
        dates = sorted(set(dates) | set(old["dates"]))[-KEEP:]
        for s, h in hist.items():
            for d, c in zip(old["dates"], old["etf"].get(s, {}).get("c", [])):
                if c is not None:
                    h.setdefault(d, c)
    etf = {s: {"n": names[s], "c": [h.get(d) for d in dates]} for s, h in hist.items() if h}
    have = sum(v["c"][-1] is not None for v in etf.values())
    if len(etf) < len(names) * 0.7:
        raise RuntimeError(f"받은 종목이 부족합니다 ({len(etf)}/{len(names)})")
    save("us.json", {"generated_at": dt.datetime.now(KST).isoformat(timespec="seconds"),
                     "complete": have >= len(etf) * 0.85, "dates": dates}, etf)
    print(f"[미국] {len(etf)}종목, 최신 {dates[-1]} ({have}종목 반영)")

if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--market", choices=["kr", "us"], required=True)
    a.add_argument("--full", action="store_true")
    a = a.parse_args()
    (build_kr if a.market == "kr" else build_us)(a.full)
