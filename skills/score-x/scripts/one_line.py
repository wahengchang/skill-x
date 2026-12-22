"""只初篩換行與空白。輸入為文字作答正文，繁中及內容交由評閱判定。"""


def check(body):
    lines = body.rstrip("\r\n").splitlines()
    passed = len(lines) == 1 and bool(lines[0].strip())
    return {"pass": passed, "score": int(passed),
            "reason": "單一非空行" if passed else "空白或多行"}
