FROM python:3.12-slim
WORKDIR /sim
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY simulateur_boitier.py simulateur_verger.py ./
ENTRYPOINT ["python", "-u", "simulateur_boitier.py"]
