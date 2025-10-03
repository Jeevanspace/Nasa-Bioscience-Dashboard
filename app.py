from flask import Flask, jsonify, request, render_template, send_from_directory
import json, os, re
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import linear_kernel
from collections import Counter, defaultdict

# --- Optional: OpenAI for abstractive summaries ---
import openai
openai.api_key = os.getenv("OPENAI_API_KEY")

BASE_DIR = os.path.dirname(__file__)
DATA_PATH = os.path.join(BASE_DIR, "data", "publications.json")

# --- Load JSON safely ---
with open(DATA_PATH, "r", encoding="utf-8") as f:
    data = json.load(f)

# Normalize into a list of dicts
if isinstance(data, dict):
    if "publications" in data:
        pubs = data["publications"]
    else:
        pubs = list(data.values())
elif isinstance(data, list):
    pubs = data
else:
    raise ValueError("Unexpected JSON structure in publications.json")

# Ensure each pub has id + abstract
for i, p in enumerate(pubs):
    if not isinstance(p, dict):
        continue
    if "id" not in p:
        p["id"] = str(i + 1)
    if "abstract" not in p or not p["abstract"]:
        p["abstract"] = p.get("summary") or p.get("description") or p.get("title", "")

# --- TF-IDF search setup ---
corpus = []
for p in pubs:
    text = " ".join([p.get("title", ""), p.get("abstract", ""), " ".join(p.get("keywords", []))])
    corpus.append(text)

vectorizer = TfidfVectorizer(stop_words="english", max_features=20000)
tfidf_matrix = vectorizer.fit_transform(corpus)

stopwords = set(vectorizer.get_stop_words() or [])

def extract_keywords(text, topn=8):
    tokens = re.findall(r"\w+", text.lower())
    tokens = [t for t in tokens if t not in stopwords and len(t) > 2]
    counts = Counter(tokens)
    return [w for w, _ in counts.most_common(topn)]

for p in pubs:
    p.setdefault("keywords", [])
    if not p["keywords"]:
        p["keywords"] = extract_keywords(p.get("abstract", ""), topn=8)

# --- Build keyword-to-id map ---
keyword_to_ids = defaultdict(list)
for p in pubs:
    for k in p.get("keywords", []):
        keyword_to_ids[k].append(p["id"])

# --- Abstractive summarization using OpenAI ---
def generate_ai_summary(title, abstract):
    if not abstract.strip():
        return ""
    prompt = f"""
Summarize this NASA bioscience publication in 3 concise sentences focusing on RESULTS and their implications for space exploration. 
Also include a one-line actionable insight for mission planners.

Title: {title}
Abstract: {abstract}
"""
    try:
        response = openai.ChatCompletion.create(
            model="gpt-4o-mini",   # or gpt-3.5-turbo if you prefer
            messages=[{"role": "user", "content": prompt}],
            max_tokens=200,
            temperature=0.3,
        )
        return response["choices"][0]["message"]["content"].strip()
    except Exception as e:
        # fallback to extractive summary
        sentences = re.split(r'(?<=[.!?])\s+', abstract)
        return " ".join(sentences[:2]) if sentences else abstract

# --- Flask App ---
app = Flask(__name__, static_folder="static", template_folder="templates")

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/search")
def api_search():
    q = request.args.get("q", "").strip()
    page = int(request.args.get("page", "1"))
    per = int(request.args.get("per", "10"))
    if not q:
        results = pubs[(page-1)*per : page*per]
        return jsonify({"total": len(pubs), "results": results})
    q_vec = vectorizer.transform([q])
    sims = linear_kernel(q_vec, tfidf_matrix).flatten()
    ranked_idx = sims.argsort()[::-1]
    results = []
    for idx in ranked_idx[:100]:
        score = float(sims[idx])
        if score <= 0:
            continue
        p = pubs[idx].copy()
        p["_score"] = score
        results.append(p)
    total = len(results)
    results = results[(page-1)*per : page*per]
    return jsonify({"total": total, "results": results})

@app.route("/api/pub/<pub_id>")
def api_pub(pub_id):
    p = next((x for x in pubs if str(x.get("id")) == str(pub_id)), None)
    if not p:
        return jsonify({"error": "not found"}), 404

    # Related pubs
    related = []
    seen = set([p["id"]])
    for k in p.get("keywords", []):
        for pid in keyword_to_ids.get(k, []):
            if pid not in seen:
                seen.add(pid)
                other = next((x for x in pubs if str(x.get("id")) == str(pid)), None)
                if other:
                    related.append(other)
    related = related[:10]

    # Abstractive summary
    abstract = p.get("abstract", "")
    summary = generate_ai_summary(p.get("title", ""), abstract)

    out = p.copy()
    out["summary"] = summary
    out["related"] = related
    return jsonify(out)

@app.route("/api/graph")
def api_graph():
    nodes = []
    id_to_index = {}
    for i, p in enumerate(pubs):
        nodes.append({"id": p["id"], "title": p.get("title", ""), "keywords": p.get("keywords", [])})
        id_to_index[p["id"]] = i
    links = []
    for k, ids in keyword_to_ids.items():
        for i in range(len(ids)):
            for j in range(i+1, len(ids)):
                links.append({"source": ids[i], "target": ids[j], "keyword": k})
    return jsonify({"nodes": nodes, "links": links})

@app.route("/static/<path:filename>")
def static_files(filename):
    return send_from_directory(os.path.join(BASE_DIR, "static"), filename)

if __name__ == "__main__":
    app.run(debug=True, port=5000)
