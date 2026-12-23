# Copyright (c) 2026 the repository owner. All rights reserved. See LICENSE.
"""System-dynamics analysis of a run: which feedback loops are present, what each one does, and how far the
result depends on the unestimated coefficients.

Loop knockout follows the behavioural approach to loop dominance (Ford 1999): switch one loop off, rerun, and
read the difference. Sensitivity follows ordinary system-dynamics practice (Forrester 1961; Sterman 2000):
vary the uncertain coefficients together and report the spread of outcomes, not one path.
Only the Python standard library is required.
"""
import math
import random

import model

# key, name, polarity (R reinforcing, B balancing), the coefficients that switch it off, and the chain of
# causes with the sign of each link. A chain with an odd number of minus signs balances.
LOOPS = [
    ('policy', 'Policy-rate rule', 'B', ('policy_inflation_response', 'policy_gap_response'),
     [('Capacity use', '+'), ('Inflation', '+'), ('Policy rate', '+'), ('Lending rate, required return', '−'), ('Investment, the quote', '+'), ('Spending', '+'), ('Capacity use', None)]),
    ('rates', 'Lending rate to investment', 'B', ('interest_sensitivity',),
     [('Policy rate', '+'), ('Real lending rate', '−'), ('Investment', '+'), ('Spending', '+'), ('Capacity use', '+'), ('Policy rate', None)]),
    ('accelerator', 'Capacity use to investment', 'R', ('accelerator',),
     [('Capacity use', '+'), ('Investment', '+'), ('Spending', '+'), ('Capacity use', None)]),
    ('extrapolation', 'Growth the quote extrapolates', 'R', ('market_extrapolation',),
     [('Realised growth', '+'), ('Perceived growth', '+'), ('Quoted multiple', '+'), ('Quoted value', None)]),
    ('liquidity', 'Money to the quote', 'R', ('liquidity_weight',),
     [('Deficits and saving', '+'), ('Household money', '+'), ('Quoted value', None)]),
    ('wealth', 'Quote to household spending', 'R', ('equity_wealth_mpc',),
     [('Quoted value', '+'), ('Household spending', '+'), ('Output', '+'), ('Earnings', '+'), ('Quoted value', None)]),
    ('q', 'Quote to investment', 'R', ('q_investment_response',),
     [('Quoted value', '+'), ('Tobin’s q', '+'), ('Investment', '+'), ('Output', '+'), ('Earnings', '+'), ('Quoted value', None)]),
    ('risk', 'Gearing to the borrowing spread', 'B', ('increasing_risk',),
     [('Investment beyond retained funds', '+'), ('Gearing', '+'), ('Borrowing spread', '−'), ('Investment', None)]),
    ('profit', 'Profitability to investment', 'R', ('profit_investment_response',),
     [('Rate of profit', '+'), ('Investment', '+'), ('Spending', '+'), ('Profits', '+'), ('Rate of profit', None)]),
    ('wages', 'Capacity use to the wage share', 'B', ('wage_pressure',),
     [('Capacity use', '+'), ('Wage share', '−'), ('Surplus share', '+'), ('Profits', None)]),
    ('markup', 'Interest to the markup', 'B', ('interest_markup_response',),
     [('Real lending rate', '+'), ('Markup', '−'), ('Wage share', '+'), ('Spending', '+'), ('Capacity use', '+'), ('Policy rate', None)]),
    ('budget', 'Budget leans against the cycle', 'B', ('fiscal_gap_response',),
     [('Capacity use', '−'), ('Government purchases', '+'), ('Spending', '+'), ('Capacity use', None)]),
    ('balances', 'Prices to real money balances', 'B', ('wealth_mpc',),
     [('Price level', '−'), ('Real money balances', '+'), ('Household spending', '+'), ('Capacity use', '+'), ('Price level', None)]),
    ('reserves', 'Reserves to the short rate', 'B', ('reserve_response',),
     [('Bank credit', '+'), ('Money per unit of base', '+'), ('Short rate', '−'), ('Investment', '+'), ('Bank credit', None)]),
    ('payments', 'Money to carry payments', 'B', ('liquidity_response',),
     [('Nominal income', '+'), ('Velocity asked of money', '+'), ('Short rate', '−'), ('Spending', '+'), ('Nominal income', None)]),
    ('specie', 'Price-specie flow', 'B', ('trade_price_response',),
     [('Price level', '−'), ('Net exports', '+'), ('Base', '+'), ('Money', '+'), ('Spending', '+'), ('Price level', None)]),
]
OUTCOMES = ('real_gdp', 'earnings', 'market_value', 'utilisation')


def _present(run, keys):
    p = run['parameters']
    return any(p[k] != 0 for k in keys) or any(s['parameter'] in keys for s in run['shocks'])


def knockout(run):
    """For each loop present on this path: the path without it, and so what the loop adds at year five and the horizon."""
    rows, p = run['rows'], run['parameters']
    last = len(rows) - 1
    marks = sorted({min(last, round(5 / p['dt'])), last})
    out = []
    for key, name, polarity, keys, chain in LOOPS:
        item = dict(key=key, name=name, polarity=polarity, chain=chain, present=_present(run, keys), effects=None, reason=None)
        if item['present']:
            try:
                other = model.simulate(dict(p, **{k: 0 for k in keys}), [s for s in run['shocks'] if s['parameter'] not in keys])['rows']
            except model.ModelError as error:
                item['reason'] = 'Without this loop the path fails: ' + str(error)
            else:
                item['effects'] = []
                for i in marks:
                    effect = dict(t=rows[i]['t'], utilisation=rows[i]['utilisation'] - other[i]['utilisation'])
                    for k in ('real_gdp', 'earnings', 'market_value'):
                        a, b = other[i][k], rows[i][k]
                        effect[k] = None if a is None or b is None or a <= 0 else b / a - 1
                    item['effects'].append(effect)
        out.append(item)
    return out


SENSITIVE = ['worker_mpc', 'owner_mpc', 'wealth_mpc', 'interest_sensitivity', 'accelerator', 'price_response', 'investment_delay',
             'expectation_delay', 'policy_delay', 'wage_delay', 'policy_inflation_response', 'policy_gap_response', 'market_delay',
             'market_duration', 'earnings_perception_delay', 'growth_perception_delay', 'market_extrapolation', 'liquidity_weight',
             'portfolio_return_response', 'equity_wealth_mpc', 'q_investment_response', 'increasing_risk', 'profit_investment_response',
             'wage_pressure', 'interest_markup_response', 'fiscal_gap_response', 'sentiment_erp',
             'reserve_response', 'liquidity_response', 'trade_price_response', 'markup_price_response']
BANDS = ('real_gdp', 'utilisation', 'inflation', 'policy_rate', 'earnings', 'quoted_cap_gdp')
LEVELS = (.05, .25, .5, .75, .95)


def _percentile(values, level):
    position = level * (len(values) - 1)
    low = math.floor(position)
    high = min(low + 1, len(values) - 1)
    return values[low] + (values[high] - values[low]) * (position - low)


def sensitivity(parameters=None, shocks=None, runs=120, spread=.2, seed=1):
    """Vary every nonzero behavioural coefficient together, each within plus or minus `spread` of its value and
    inside its own range, on a Latin hypercube. Paths that leave the model's domain are counted, not hidden."""
    if isinstance(runs, bool) or not isinstance(runs, int) or not 20 <= runs <= 400:
        raise ValueError('Use between 20 and 400 sensitivity paths.')
    if isinstance(spread, bool) or not isinstance(spread, (int, float)) or not .01 <= spread <= .5:
        raise ValueError('The spread must be between 1% and 50%.')
    p = model.validate({} if parameters is None else parameters)
    shocks = model.validate_shocks([] if shocks is None else shocks, p)
    central = model.simulate(p, shocks)['rows']
    keys = [k for k in SENSITIVE if p[k] != 0]
    rng = random.Random(seed)
    strata = {k: rng.sample(range(runs), runs) for k in keys}
    series = {k: [[] for _ in central] for k in BANDS}
    failed, reasons = 0, []
    for n in range(runs):
        draw = {}
        for k in keys:
            low = max(model.SCHEMA[k]['minimum'], p[k] * (1 - spread))
            high = min(model.SCHEMA[k]['maximum'], p[k] * (1 + spread))
            draw[k] = low + (high - low) * (strata[k][n] + rng.random()) / runs
        try:
            rows = model.simulate(dict(p, **draw), shocks)['rows']
        except model.ModelError as error:
            failed += 1
            if len(reasons) < 3 and str(error) not in reasons:
                reasons.append(str(error))
            continue
        for k in BANDS:
            for i, f in enumerate(rows):
                if f[k] is not None:
                    series[k][i].append(f[k])
    bands = {}
    for k in BANDS:
        bands[k] = {str(level): [None if len(v) < 5 else _percentile(sorted(v), level) for v in series[k]] for level in LEVELS}
    return dict(t=[f['t'] for f in central], bands=bands, central={k: [f[k] for f in central] for k in BANDS},
                runs=runs, completed=runs - failed, failed=failed, reasons=reasons, keys=keys, spread=spread, seed=seed,
                note='Each coefficient moves within the stated spread of its value and inside its own range. The bands show how much the result depends on assumptions that were never estimated; they are not forecast intervals.')
