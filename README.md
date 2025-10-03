# NASA Bioscience Dashboard — Full Project (Ready to Run)

This project is a self-contained Flask application that provides:

- TF-IDF based search over publications.
- Publication detail API with extractive summaries and related items by keywords.
- Knowledge-graph style nodes/links endpoint.
- Modern black & white frontend UI (search, results, detail, graph preview).
- Dockerfile for containerized run.

## Quick start (local)

```bash
python -m venv venv
source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
python app.py
# open http://127.0.0.1:5000/
```

## Docker

```bash
docker build -t nasa-bioscience-dashboard .
docker run -p 5000:5000 nasa-bioscience-dashboard
# open http://localhost:5000/
```

## Notes & Next Steps

- This project uses the provided `data/publications.json` file as the dataset.
- For better summaries, consider integrating OpenAI or local transformer models.
- For semantic search and embeddings, integrate OpenAI/other embedding models or use faiss/local vector DB.
