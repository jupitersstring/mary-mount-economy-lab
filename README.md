# Mary Mount Economy Lab

**Public source for inspection. All rights reserved. Written permission is required for product use or reuse beyond GitHub's platform permissions.** See [LICENSE](LICENSE). The owner's font files are not part of this repository; without them the pages are set in Times New Roman.

An economic systems laboratory connecting fiscal and monetary policy, credit, work and leisure, wages, household wealth and ownership to corporate cash flows and security valuations, and reconciling that economy with observed financial markets.

![The loop, live: one year's flows from spending to the market price](docs/reconcile-preview.jpg)

[Per-capita charts](docs/percapita-preview.png) · [Mobile charts](docs/percapita-mobile.png) · [Guided mechanism map](docs/guided-preview.jpg)

## What is included

- **Economy and markets**, the opening view:
  - A live flow of one year, from spending to income to company accounts to owners to the market price, with a regime and experiment picker, twelve switches in three groups, eight sliders and a twelve-chart simulation grid. With Live on, a change recomputes both paths.
  - A market tape of observed figures with dates and sources (equity value / GDP, profits / GDP, nominal and real 10-year yields, policy rate, credit spread, Tobin's q, inflation and growth). Any figure can be typed over; a missing figure stays missing.
  - What the market price requires of the economy, read three ways: the equity risk premium alone, growth alone, or profits alone.
  - Five bridges that each close exactly: model value to market price; where profits come from (Kalecki–Levy); the bond yield in its parts; the price of capital (Tobin's q, quoted against foresight value); and household wealth as saved, retained or marked.
  - "Start both paths from the tape", which opens the reference at observed profits, yields and market value at normal capacity use.
  - Five further panels in the Cambridge and Kalecki–Levy tradition: Sraffa's wage–profit frontier against the market's required return; rates of return side by side; Kalecki's profits by class, degree of monopoly and a wage-led or profit-led test; Godley's three balances and stock-flow norms with Keen's debt measures and Minsky's financing positions; and a system-dynamics register of twelve feedback loops with loop knockout and sensitivity bands.
  - Three panels on money and prices: the price level read by costs (money wage, productivity, markup) and by money (money, velocity, output), both exact; every money figure beside its quantity, with the base, the money built on it and where output comes from; and the same economy and experiment rerun under eight constitutions of money, side by side.
- Seven optional mechanisms from that tradition, each off by default: lenders pricing gearing (Kalecki, Minsky), investment following the rate of profit (Kalecki, Robinson, Steindl), wage pressure from tight capacity (Kalecki, Goodwin), the interest rate as a regulator of the markup (Sraffa, Pivetti), a budget that leans against the cycle (Kalecki, Lerner), and portfolio balance in the quoted market (Tobin, Godley and Lavoie).
- A quoted market inside the model: a stock that closes on perceived earnings, required return and extrapolated growth, with two optional feedback loops to household spending and to investment through q. Both loops are off by default, and at zero every real path is unchanged.
- A question-led walkthrough, clickable mechanism map, exact earnings/value bridges and plain-language definitions.
- Per-capita real output, consumption, household income and wealth, corporate earnings and public liabilities, with a population comparison.
- Interactive charts with values, common-base indices and differences, shock timing, shared year inspection, and CSV/SVG exports.
- A stock-flow accounting core, transaction matrix and explicit balance-sheet counterparts.
- Twenty-one interpretive economic archetypes, including Kalecki, Sraffa, Godley, Minsky and Keen and five money constitutions (gold with fractional reserves, a fixed-supply token base with credit, full reserve closed and open to specie flows, a narrow bank), and six component controls; every assumption has a slider and a number field.
- Twenty-two experiments with reference and alternative paths, animation and phase plots, including a run on the banks, hoarding, new base, more competition and sellers raising markups.
- Fisher 100% Money and Benes–Kumhof transition illustrations.
- Corporate P/E, P/S and EV multiples, FCFE reconciliation and a macro-sensitive issuer DCF with explicit financing claims.
- An official-source FRED snapshot, quarterly CSV import, issuer JSON import, saved cases and data exports.
- Primary-source research, equations, a prototype audit, and a verification record.

The model is an original, uncalibrated synthesis. Readings of the market price are conditional on the model's own path and are not forecasts. The quoted market's delays and duration are unestimated behavioural assumptions. The Fisher/Kumhof dynamic paths use a simplified accommodating Treasury-funding closure and do not replicate the authors' full models. Political bundles are interpretive parameter mappings, not empirical policy estimates.

## Run — owner or authorized users

Python 3.9 or later; standard library only for the application. Node.js 18 or later is needed only for the JavaScript tests. After obtaining any required permission:

```sh
python3 hard_money_forrester_with_knobs.py
```

The launcher opens `http://127.0.0.1:8765/`. Use `--port 8766` if needed. Stop with Ctrl+C. Opening `index.html` directly displays the included saved example; new calculations and live knobs require the local server. The launcher binds to loopback and is not a production hosting service.

```sh
python3 -m unittest discover -s tests -v
node --test tests/*.cjs
python3 hard_money_forrester_with_knobs.py --case data/example_case.json --csv results.csv
python3 hard_money_forrester_with_knobs.py --refresh-data
```

`--refresh-data` reads the official FRED series pages. The eight expenditure series are required; the six market series are optional, and one that cannot be read is listed as unread while the rest are kept.

## Read

Start the launcher to view these HTML documents in a browser:

- [How to read the lab](ux-guide.html)
- [Research and primary sources](research.html)
- [Implemented equations and model boundaries](methods.html), including [the quoted market and the reconciliation](methods.html#reconcile)
- [Seventeen computed experiments](experiments.html)
- [Valuation prototype audit](prototypes.html)
- [Run and reproduce](guide.html)
- [Verification](verification.html)
- [Rights and permissions](permissions.html)

The tests cover accounting, capital formation, ownership, household borrowing, labour choices, reform ledgers, matched valuation ratios, missing claims/FX, terminal conditions, data validation, local HTTP routes, the quoted market and its feedback loops, the tape, every bridge identity, the three readings, the tape anchors, the seven optional mechanisms, loop knockout and sensitivity. Historical browser replay evidence is distinguished from current checks in `verification.json`.

## Look

The pages wear Mason Lamp: lamplit ivory, lampblack and one brass accent, with rises in night blue and falls in oxblood. Text is set at 12.5 px on a 16 px line and gaps step by 3 : 2. The four Aureate Mason Lamp families each have one job: Serif for text, Display for titles, Terminal for figures and charts, Sans for notes and table heads in small capitals. `lamp-faces.css` names the font files and expects them in `fonts/mason/`, which is not tracked; when they are absent the same rules fall back to Times New Roman, Helvetica and the system's fixed-width face.

## Data and privacy

The included issuer and case inputs are illustrative. The FRED snapshot is dated, latest-vintage context rather than a point-in-time calibration. The tape's equity value, net worth and profits are all for nonfinancial corporate business, so their ratios are matched; the model's business sector is broader. Imported issuer inputs require explicit source, currency and date information; missing claims remain unknown.

Font files, original private notebooks, local working directories, credentials and personal machine paths are excluded. Referenced research and data retain their own rights and terms.

## Permissions

Contact [the repository owner](https://github.com/jupitersstring) for written permission. Public visibility and GitHub's viewing/forking functionality do not grant a general license to deploy, reuse, redistribute or commercialize the product. No font license is supplied by this repository.
