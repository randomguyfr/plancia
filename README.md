# Plancia — versione Vercel

Whiteboard dark stile FigJam, ospitata su Vercel. Niente da avviare: apri il link e lavori.

## Messa online (una volta sola, ~5 minuti)

1. **Carica il codice su GitHub**: crea un repository (anche privato) e carica il contenuto di questa cartella.
2. **Importa su Vercel**: vercel.com/new → scegli il repository → Deploy. Non serve cambiare nessuna impostazione.
3. **Collega lo storage**, dal progetto su Vercel → scheda *Storage*:
   - *Create Database* → **Upstash for Redis** (piano Free) → Connect al progetto. Qui vivono progetti e anteprime.
   - *Create* → **Blob** → Connect al progetto. Qui vivono le immagini.
4. **Imposta la password**: *Settings → Environment Variables* → aggiungi `APP_PASSWORD` con la password che vuoi.
5. **Rideploya**: *Deployments* → ultimo deploy → *Redeploy* (serve per far leggere le nuove variabili).

Apri l'indirizzo `https://<nome-progetto>.vercel.app`. Il browser chiede utente e password: l'utente può essere qualsiasi cosa, conta solo la password.

## Limiti del piano gratuito

- Redis: 256 MB e 500.000 operazioni al mese. Ogni salvataggio usa 2 operazioni.
- Blob: 1 GB di immagini, 2.000 caricamenti al mese.
- Le immagini oltre ~3,8 MB vengono ridotte automaticamente (max 2560 px) prima del caricamento.
- Le immagini su Blob hanno un indirizzo pubblico ma impossibile da indovinare. Tutto il resto è dietro password.

## Struttura

- `public/` interfaccia (HTML, CSS, JS, font Ronzino)
- `api/` funzioni serverless: progetti, anteprime, upload, anteprime dei link
- `lib/store.js` accesso a Redis
- `proxy.js` protezione con password

## Licenze
Font Ronzino © Collletttivo, SIL Open Font License. Icone Lucide, ISC.
