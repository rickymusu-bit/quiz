# Hellscape: stanze e camera

Versione 1.1.0, 30 novembre 2026.

Fonte: indicazioni dell'autore nella conversazione del 30 novembre 2026, con le risposte alle domande di chiarimento. Questo documento le raccoglie come specifica di progetto. Per stanze e camera prevale sulle parti in conflitto della [specifica delle città procedurali 3D](HELLSCAPE_PROCEDURAL_3D_CITIES.md) (inquadratura scelta per tipo di stanza, composizione delle stanze); per il resto quella specifica resta valida.

## Regola generale delle stanze

Niente generazione totalmente casuale. Ogni stanza è caratterizzata da un particolare elemento architettonico, che si ripete in proporzioni e quantità tali da dare un senso di orrore spaziale. Le stanze sono descritte dall'autore una per una; il seme varia le misure entro la descrizione, non la natura della stanza.

## Stanze descritte

### Arcate (acquedotto)

- Pareti di arcate sovrapposte su più piani, in stile acquedotto romano, disposte di traverso al percorso, parallele fra loro, una dopo l'altra lungo la stanza.
- Lungo la direzione di corsa passa un'altra arcata, perpendicolare alle precedenti e sotto di esse: il giocatore corre in cima a questa e attraversa i fornici delle pareti trasversali.
- Procedendo, il giocatore vede l'avvicendarsi di arcate più larghe, più strette, più alte, più basse: ogni parete trasversale ha archi di misura diversa dalla precedente.
- Guardando di lato, vede altre arcate longitudinali parallele alla sua, più alte o più basse.
- Le pareti si perdono nella foschia in larghezza, in alto e verso il basso.

Tipo di stanza: ponte (si corre in cima a un acquedotto sul vuoto). Proposta dell'implementazione, modificabile.

Scelte dell'implementazione (`hellscape3d/src/run/arcades.ts`), da confermare: quattro pareti per tratto ripetuto, archi alternativamente larghi e stretti, imposta del fornice sul percorso fra 4 e 10 unità sopra il piano di calpestio perché la camera alle spalle inquadri le pareti in arrivo.

### Altre stanze

Finché non sono descritte, corridoio, sala e pozzo restano vuoti: percorso, piloni e foschia, come segnaposto. Partenza, bivio e uscita restano come sono (archi della partenza, pareti con le porte).

## Camera (tutto il gioco)

- Di default la camera sta dietro al giocatore.
- Il giocatore la fa girare attorno al personaggio con le frecce direzionali e, sugli schermi touch (e con il mouse), trascinando sulla scena.

Scelte dell'implementazione, da confermare:

- la camera sta appena di lato rispetto alla verticale dietro il personaggio, perché il corpo non copra il percorso davanti;
- sinistra e destra girano lo sguardo, su e giù alzano e abbassano la camera; trascinando, la scena segue il dito;
- l'angolo scelto resta, anche cambiando stanza, finché il giocatore non lo cambia;
- con la domanda aperta la camera guarda il personaggio, che resta sopra il pannello.

## Registro delle variazioni

- 1.0.0 (30 novembre 2026): prima versione. Regola generale, stanza delle arcate, stanze segnaposto, camera alle spalle e girevole.
- 1.1.0 (30 novembre 2026): scelte dell'implementazione della stanza delle arcate.
