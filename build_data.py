#!/usr/bin/env python3
"""Parse BĐS exam prep markdown files and answer keys into data.js."""

import glob
import json
import os
import re

SOURCE_DIR = "/Volumes/Data Mac/Học/Thi BĐS/Tai-lieu-on-tap"
OUT_JS = "/Volumes/Data Mac/Học/Thi BĐS/App-On-Thi/data.js"

SECTION_FOOTERS = {
    "pháp luật dân sự",
    "pháp luật đất đai",
    "luật kinh doanh bất động sản",
    "pháp luật kinh doanh bất động sản",
    "pháp luật kinh doanh bđs",
    "pháp luật về nhà ở",
    "xử lý vi phạm hành chính",
    "thị trường bất động sản",
    "pháp luật phòng, chống rửa tiền",
    "pháp luật công chứng",
    "giá bất động sản",
    "pháp luật đầu tư",
    "pháp luật doanh nghiệp",
    "pháp luật thuế",
}


def find_source_files():
    files = sorted(glob.glob("/Volumes/Data Mac/Ho*c/Thi B*S/Tai-lieu-on-tap/*.md"))
    cs_q = [f for f in files if "CƠ SỞ" in os.path.basename(f) or "CƠ SỞ" in os.path.basename(f)][0]
    cm_q = [f for f in files if "CHUYÊN MÔN" in os.path.basename(f) or "CHUYÊN MÔN" in os.path.basename(f)][0]
    cs_a = [f for f in files if "DAP_AN_KIEN_THUC_CO_SO" in os.path.basename(f)][0]
    cm_a = [f for f in files if "DAP_AN_KIEN_THUC_CHUYEN_MON" in os.path.basename(f)][0]
    return cs_q, cs_a, cm_q, cm_a


def flatten_line(line: str) -> str:
    s = line.strip()
    if not s:
        return ""
    if s.startswith("|") and s.endswith("|"):
        inner = s[1:-1].strip()
        if re.fullmatch(r"[\s\|\-:]+", inner):
            return ""
        cells = [c.strip() for c in s.split("|")[1:-1]]
        joined = " ".join(c for c in cells if c)
        return re.sub(r"\s+", " ", joined).strip()
    return s


def parse_answers_cs(path: str):
    with open(path, encoding="utf-8") as fh:
        lines = fh.readlines()
    sections = []
    cur = None
    for line in lines:
        m = re.match(r"^##\s+(PHẦN\s+[IVXLCDM]+\..*?)(?:\s*\(\d+\s*câu\))?$", line.strip())
        if m:
            cur = {"title": m.group(1).strip(), "answers": {}}
            sections.append(cur)
        elif cur:
            for num, ans in re.findall(r"\*\*(\d+)([A-D\?])\*\*", line):
                cur["answers"][int(num)] = None if ans == "?" else ans
    return sections


def parse_answers_cm(path: str):
    with open(path, encoding="utf-8") as fh:
        txt = fh.read()
    ans = {}
    for num, a in re.findall(r"\*\*(\d+)([A-D\?])\*\*", txt):
        ans[int(num)] = None if a == "?" else a
    return ans


def is_ref_or_footer(s: str) -> str:
    """Return 'ref' if s is a legal reference, 'footer' if section footer, else ''."""
    low = s.lower().strip()
    if low in SECTION_FOOTERS:
        return "footer"
    if s.startswith("Căn cứ") or re.match(r"^\((?:Căn cứ|Điều|Khoản|Luật|Nghị định|Thông tư|Bộ luật)", s):
        return "ref"
    return ""


def clean_inline_ref(q: dict):
    """Extract inline 'Căn cứ...' from the end of options into q['ref']."""
    for k, val in list(q["options"].items()):
        m = re.search(r"\s+(Căn cứ(?:\s+pháp luật)?\s*:.*)$", val)
        if m:
            q["options"][k] = val[:m.start()].strip()
            q["ref"].append(m.group(1).strip())


def parse_questions(path: str, has_sections: bool = False):
    with open(path, encoding="utf-8") as fh:
        raw_lines = fh.readlines()

    sections = []
    cur_sec = {"title": "KIẾN THỨC CHUYÊN MÔN", "questions": []}
    if not has_sections:
        sections.append(cur_sec)

    cur_q = None
    cur_opt = None
    in_ref = False

    for raw in raw_lines:
        s = flatten_line(raw)
        if not s or s == "ViệnNhânLựcThịnhVượng" or s == "ccc":
            continue
        if any(h in s for h in ["CTCP VIỆN NGHIÊN CỨU", "NGUỒN NHÂN LỰC THỊNH VƯỢNG", "BỘ CÂU HỎI PHỤC VỤ", "Phần thi:"]):
            continue

        if has_sections and re.match(r"^PHẦN\s+[IVXLCDM]+\.", s):
            if cur_q:
                cur_sec["questions"].append(cur_q)
                cur_q = None
            cur_sec = {"title": s, "questions": []}
            sections.append(cur_sec)
            cur_opt = None
            in_ref = False
            continue

        mq = re.match(r"^Câu\s+(\d+)\.\s*(.*)$", s)
        if mq:
            if cur_q:
                cur_sec["questions"].append(cur_q)
            cur_q = {
                "num": int(mq.group(1)),
                "text": mq.group(2).strip(),
                "options": {},
                "ref": [],
            }
            cur_opt = None
            in_ref = False
            continue

        if cur_q is None:
            continue

        mopt = re.match(r"^([A-D])\.\s*(.*)$", s)
        if mopt:
            cur_opt = mopt.group(1)
            cur_q["options"][cur_opt] = mopt.group(2).strip()
            in_ref = False
            continue

        kind = is_ref_or_footer(s)
        if kind == "footer":
            in_ref = False
            cur_opt = None
            continue
        if kind == "ref":
            cur_q["ref"].append(s.strip("()"))
            in_ref = True
            cur_opt = None
            continue

        if in_ref:
            cur_q["ref"].append(s)
        elif cur_opt:
            cur_q["options"][cur_opt] += " " + s
        else:
            cur_q["text"] += (" " if cur_q["text"] else "") + s

    if cur_q:
        cur_sec["questions"].append(cur_q)

    return sections


def main():
    cs_q_path, cs_a_path, cm_q_path, cm_a_path = find_source_files()

    cs_q_secs = parse_questions(cs_q_path, has_sections=True)
    cs_a_secs = parse_answers_cs(cs_a_path)

    assert len(cs_q_secs) == len(cs_a_secs), f"Section count mismatch: {len(cs_q_secs)} vs {len(cs_a_secs)}"

    cs_sections_out = []
    cs_total = 0
    cs_no_ans = 0
    for idx, (q_sec, a_sec) in enumerate(zip(cs_q_secs, cs_a_secs), 1):
        items = []
        for q in q_sec["questions"]:
            clean_inline_ref(q)
            ans = a_sec["answers"].get(q["num"])
            if ans is None:
                cs_no_ans += 1
            items.append({
                "id": f"cs-{idx}-{q['num']}",
                "num": q["num"],
                "part": "co_so",
                "sectionIndex": idx,
                "sectionTitle": q_sec["title"],
                "question": q["text"],
                "options": q["options"],
                "answer": ans,
                "ref": " | ".join(q["ref"]) if q["ref"] else "",
            })
            cs_total += 1
        cs_sections_out.append({
            "index": idx,
            "title": q_sec["title"],
            "count": len(items),
            "questions": items,
        })

    cm_q_secs = parse_questions(cm_q_path, has_sections=False)
    cm_ans = parse_answers_cm(cm_a_path)
    cm_items = []
    cm_no_ans = 0
    for q in cm_q_secs[0]["questions"]:
        # Skip duplicate removed question 122 ("Bỏ do trùng nội dung câu 53")
        if q["num"] == 122 and not q["options"]:
            continue
        ans = cm_ans.get(q["num"])
        if ans is None:
            cm_no_ans += 1
        cm_items.append({
            "id": f"cm-{q['num']}",
            "num": q["num"],
            "part": "chuyen_mon",
            "sectionIndex": 1,
            "sectionTitle": "KIẾN THỨC CHUYÊN MÔN",
            "question": q["text"],
            "options": q["options"],
            "answer": ans,
            "ref": " | ".join(q["ref"]) if q["ref"] else "",
        })

    payload = {
        "co_so": {
            "title": "Kiến thức Cơ sở",
            "total": cs_total,
            "noAnswerCount": cs_no_ans,
            "sections": cs_sections_out,
        },
        "chuyen_mon": {
            "title": "Kiến thức Chuyên môn",
            "total": len(cm_items),
            "noAnswerCount": cm_no_ans,
            "sections": [
                {
                    "index": 1,
                    "title": "KIẾN THỨC CHUYÊN MÔN (Trọn bộ)",
                    "count": len(cm_items),
                    "questions": cm_items,
                }
            ],
        },
    }

    with open(OUT_JS, "w", encoding="utf-8") as fh:
        fh.write("window.EXAM_DATA = ")
        json.dump(payload, fh, ensure_ascii=False)
        fh.write(";\n")

    print(f"Generated {OUT_JS}")
    print(f"Co so: {cs_total} questions across {len(cs_sections_out)} sections (no-answer: {cs_no_ans})")
    print(f"Chuyen mon: {len(cm_items)} questions (no-answer: {cm_no_ans})")


if __name__ == "__main__":
    main()
