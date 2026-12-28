# SPEEDCUBING! — Timer & Torneo

PWA completamente autonoma per allenamento e tornei scolastici di Rubik 3×3.

## Funzioni
- Due sensori multitouch laterali. Appoggia entrambi gli indici; dopo 550 ms i sensori diventano verdi; solleva un dito per avviare. Rilascia entrambi i sensori e poi appoggia nuovamente entrambe le dita per fermare.
- Tastiera alternativa: A (sinistra) e L (destra), premuti contemporaneamente.
- Suoni per pronto, partenza, fine e avvisi durante l'ispezione.
- Cronometro misurato con `performance.now()`, visualizzato al centesimo di secondo.
- Opzione ispezione da 15 s, con avvisi dopo 8 e 12 s e penalità automatiche +2 / DNF.
- Scramble 3×3 in notazione Singmaster di 20 o 25 mosse, con vincolo di assi diversi nelle mosse consecutive. Applicarli partendo dal cubo risolto (bianco sopra, verde davanti), mantenendo fisso l’orientamento di riferimento.
- Storico locale separato per atleta; media aritmetica dei tempi validi, record, ultime 3/5/12 e media Ao5 (esclusi migliore e peggiore nell'ultima cinquina).
- Contrassegno manuale +2 e DNF, cancellazione risultati, export CSV, backup e ripristino JSON.
- Modalità giorno/notte, PWA installabile e funzionamento offline dopo il primo caricamento.

## Pubblicazione su GitHub Pages
1. Crea una repository **pubblica** chiamata `speedcubing` sul tuo GitHub.
2. Carica nella **radice** della repository tutti i file e la cartella `icons` contenuti in questo ZIP (non caricare la cartella esterna come sottocartella).
3. Vai in **Settings → Pages**, scegli **Deploy from a branch**, `main`, cartella `/ (root)`, salva.
4. Apri `https://NOMEUTENTE.github.io/speedcubing/` (sostituisci `NOMEUTENTE` col tuo).
5. Su iPad/iPhone: Safari → Condividi → Aggiungi alla schermata Home. Su PC usa l'opzione di installazione del browser.

La PWA richiede HTTPS o localhost per il service worker e il salvataggio offline. I file possono essere provati in locale con un semplice server HTTP (`python -m http.server 8000`) da browser su `http://localhost:8000`.

## Limiti e precauzioni
- **Non è un dispositivo omologato WCA.** I touchscreen presentano una latenza diversa dagli Stackmat; per un torneo scolastico è opportuno utilizzare lo stesso tipo di dispositivo per tutti e verificare la risposta dei due sensori prima della gara.
- Gli scramble qui generati sono sequenze casuali **random-move**, non stati casuali uniformi **random-state** come richiesti per competizioni ufficiali WCA. Non sono ufficiali né certificati.
- Per non arrestare accidentalmente la prova, dopo la partenza occorre lasciare **entrambi** i sensori prima di poter fermare il cronometro.
- I dati sono salvati con localStorage sul dispositivo e sul browser in uso, non online: esportare il backup JSON regolarmente.
- Le medie aritmetiche 'ultime 3/5/12' richiedono rispettivamente 3/5/12 prove consecutive: un DNF rende quella media DNF. La media totale esclude DNF. La statistica Ao5 è calcolata secondo il criterio dello scarto migliore/peggiore e tiene conto di un massimo di un DNF.

Ideazione didattica: Flavio Naretti. Progetto realizzato con ChatGPT.
