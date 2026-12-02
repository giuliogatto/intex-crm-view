# Schede Prototipo (PWA)

Progressive web app per creare e gestire le schede prototipo (ricetta → prototipo → approvato → campionario → produzione) con input vocale e selezione da anagrafiche gestionale.

Gira in container separati, sulla rete `intex_network`, e condivide con la consultazione Intex:

- **database**: stessa connessione (`env_file: ../backend/.env`);
- **utenti e login**: stessa tabella `users`, stesso codice di autenticazione (`../backend/auth.py`, `database.py`, `audit.py` montati read-only nel container API).

| Servizio | Container | Porta host |
|----------|-----------|------------|
| API (Bottle/gunicorn) | `schede-prototipo-api` | 5448 |
| Frontend (Vite in dev, nginx in prod) | `schede-prototipo-frontend` | 5449 |

Il frontend inoltra `/api/*` al container API (proxy Vite in dev, nginx in prod): il telefono parla con un'unica origine.

## Avvio

Prerequisito: database e rete già attivi (`cd ../data && docker compose up -d`).

```bash
cd app-schede-prototipo
docker compose up -d                                   # sviluppo, hot reload
docker compose -f docker-compose.prod.yml up -d --build  # produzione
```

App su [http://localhost:5449](http://localhost:5449). All'avvio l'API applica la migration idempotente `api/migrations/create-schede-prototipo.sql`.

## Android: HTTPS obbligatorio

Microfono (Web Speech API, riconoscimento Google su Chrome Android), installazione PWA e service worker funzionano solo in contesto sicuro: `https://` oppure `localhost`. In produzione esporre la porta 5449 dietro un dominio HTTPS (come per `api.doc2class.com`).

Per provare da telefono in rete locale senza certificato: su Chrome Android aprire `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, aggiungere `http://<ip-del-pc>:5449` e riavviare Chrome.

## Codice ciclo interno

Calcolato automaticamente alla creazione secondo la convenzione già usata in gestionale:

```
{codice_cliente}_{progressivo 4 cifre}_{revisione 2 cifre}     es. 2142_0025_01
```

Il progressivo continua la numerazione del cliente: massimo tra i cicli `cicli_testate.codice_ciclo` con quel formato e le schede già create, +1. Il N° archiviazione viene proposto come `LAV.{progressivo}` (modificabile). "Nuova revisione" crea una scheda con stesso progressivo e revisione successiva (`_02`, `_03`…).

## Dati

| Tabella | Contenuto |
|---------|-----------|
| `schede_prototipo` | Testata: cliente, articolo, stagione, stato, note, codice ciclo interno, versione corrente |
| `schede_prototipo_fasi` | Fasi ordinate (`codice_fase` da `fasi_lavoro` oppure testo libero) con nota |
| `schede_prototipo_foto` | Metadati foto (file nel volume `schede_foto`, con miniatura) |
| `schede_prototipo_versioni` | Snapshot completo a ogni salvataggio, campi modificati, utente |

Nessuna FK verso le anagrafiche importate da CSV (l'import fa `TRUNCATE`): codici e descrizioni sono copiati sulla scheda.

Le foto sono nel volume Docker `app-schede-prototipo_schede_foto`, da includere nei backup insieme al dump del database.
