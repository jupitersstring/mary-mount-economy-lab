# Copyright (c) 2026 the repository owner. All rights reserved. See LICENSE.
"""Reconcile the model economy with financial markets.

Three kinds of statement are kept apart:

  identities  exact accounting of the model's own rows: where profits come from, how household wealth
              changes, and the split of a nominal yield into a real yield and inflation compensation;
  readings    what an observed market price implies when one assumption alone is asked to carry the gap;
  anchors     opening values a user may copy from the tape into a case, each with its stated basis.

Nothing here estimates a behavioural parameter, and a missing observation stays missing. The tape is a small
set of observed market figures; each carries its date, its source and whether it was observed or typed in.
Only the Python standard library is required.
"""
import math

import model

# key: label, unit ('rate' is a fraction per year, 'multiple' is times), lowest and highest accepted, meaning
TAPE = {
    'equity_gdp': ('Equity market value / GDP', 'multiple', .01, 20, 'Corporate equities at market value over annual nominal GDP.'),
    'profit_gdp': ('After-tax profits / GDP', 'rate', .001, .5, 'Corporate profits after tax over nominal GDP, for the same companies as the equity value.'),
    'nominal_10y': ('10-year nominal yield', 'rate', -.02, .3, 'Government bond yield at ten years.'),
    'real_10y': ('10-year inflation-indexed yield', 'rate', -.05, .2, 'Inflation-indexed government bond yield at ten years.'),
    'policy_rate': ('Policy rate', 'rate', -.02, .3, 'Overnight rate set or targeted by the central bank.'),
    'credit_spread': ('Corporate credit spread', 'rate', 0, .3, 'Investment-grade corporate yield over the government yield.'),
    'equity_q': ('Equity value / net worth at replacement cost', 'multiple', .01, 20, 'Tobin’s q for equity: market value over corporate net worth.'),
    'inflation': ('Inflation, four quarters', 'rate', -.2, .5, 'Change in the GDP price deflator over four quarters.'),
    'nominal_growth': ('Nominal GDP growth, four quarters', 'rate', -.5, .5, 'Change in nominal GDP over four quarters.'),
}
FIELDS = {k: dict(label=v[0], unit=v[1], minimum=v[2], maximum=v[3], help=v[4]) for k, v in TAPE.items()}
MISSING = dict(value=None, as_of=None, source=None, status='missing')
PROFIT_LABELS = ['Net investment', 'Government deficit', 'Net exports', 'Dividends paid', 'Less household saving']


def _observations(snapshot, key):
    for s in (snapshot or {}).get('series', []):
        if s.get('series_id') == key:
            return {x['date']: (x['value'], x['period']) for x in s['observations']}
    return {}


def _ratio(snapshot, top, bottom, scale=1.):
    """Same-date ratio of two series; never mixes dates."""
    a, b = _observations(snapshot, top), _observations(snapshot, bottom)
    common = set(a) & set(b)
    if not common:
        return dict(MISSING)
    date = max(common)
    if b[date][0] <= 0:
        return dict(MISSING)
    return dict(value=a[date][0] * scale / b[date][0], as_of=a[date][1], source=f'FRED {top} ÷ {bottom}', status='observed')


def _latest(snapshot, key, scale=1., among=None):
    a = _observations(snapshot, key)
    dates = set(a) & set(among) if among is not None else set(a)
    if not dates:
        return dict(MISSING)
    date = max(dates)
    return dict(value=a[date][0] * scale, as_of=a[date][1], source='FRED ' + key, status='observed')


def _four_quarter_change(snapshot, key):
    a = _observations(snapshot, key)
    for date in sorted(a, reverse=True):
        before = str(int(date[:4]) - 1) + date[4:]
        if before in a and a[before][0] > 0:
            return dict(value=a[date][0] / a[before][0] - 1, as_of=a[date][1] + ' on ' + a[before][1], source='FRED ' + key, status='observed')
    return dict(MISSING)


def from_snapshot(snapshot):
    """Read the tape from the saved public-data snapshot. Flows are SAAR; Z.1 levels are in millions."""
    pair = set(_observations(snapshot, 'GS10')) & set(_observations(snapshot, 'FII10'))
    return {
        'equity_gdp': _ratio(snapshot, 'NCBEILQ027S', 'GDP', .001),
        'profit_gdp': _ratio(snapshot, 'NFCPATAX', 'GDP'),
        'nominal_10y': _latest(snapshot, 'GS10', .01, pair or None),
        'real_10y': _latest(snapshot, 'FII10', .01, pair or None),
        'policy_rate': _latest(snapshot, 'FEDFUNDS', .01),
        'credit_spread': _latest(snapshot, 'BAA10YM', .01),
        'equity_q': _ratio(snapshot, 'NCBEILQ027S', 'TNWMVBSNNCB'),
        'inflation': _four_quarter_change(snapshot, 'GDPDEF'),
        'nominal_growth': _four_quarter_change(snapshot, 'GDP'),
    }


def validate_entered(entered):
    """Typed-in tape values. None leaves the snapshot value in place; a number replaces it and is marked."""
    if entered is None:
        return {}
    if not isinstance(entered, dict):
        raise ValueError('Market tape entries must be an object.')
    unknown = set(entered) - set(FIELDS) - {'as_of', 'source'}
    if unknown:
        raise ValueError('Unknown market tape entries: ' + ', '.join(sorted(unknown)))
    clean = {}
    for k in ('as_of', 'source'):
        if k in entered and entered[k] is not None:
            if not isinstance(entered[k], str) or len(entered[k]) > 180:
                raise ValueError('Invalid market tape note.')
            clean[k] = entered[k]
    for k, f in FIELDS.items():
        v = entered.get(k)
        if v is None:
            continue
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not f['minimum'] <= v <= f['maximum']:
            raise ValueError(f"{f['label']} must be between {f['minimum']} and {f['maximum']}, or left empty.")
        clean[k] = v
    return clean


def tape(snapshot=None, entered=None):
    entered = validate_entered(entered)
    out = from_snapshot(snapshot)
    for k in FIELDS:
        if k in entered:
            out[k] = dict(value=entered[k], as_of=entered.get('as_of') or 'Date not stated',
                          source=entered.get('source') or 'Entered by the user', status='entered')
    return out


def _value(t, key):
    return t[key]['value']


def profit_sources(f):
    """Kalecki–Levy: net earnings restated by the spending and saving of every other sector."""
    parts = [f['investment'] - f['depreciation'], f['deficit'], f['net_exports'], f['dividend'],
             -(f['worker_saving'] + f['owner_saving'])]
    return dict(parts=parts, earnings=f['earnings'], residual=sum(parts) - f['earnings'])


def wealth_bridge(run):
    """Household wealth since the opening date: saved out of income, retained by companies, or marked."""
    rows, p = run['rows'], run['parameters']
    share = 1 - p['public_equity_fraction']
    first = rows[0]
    liquid = lambda f: f['worker_net_liquid_wealth'] + f['owner_deposits']
    land = lambda f: f['worker_land_value'] + f['owner_land_value']
    saved = retained = 0.
    out = []
    for i, f in enumerate(rows):
        if i:
            g = rows[i - 1]
            dt = f['t'] - g['t']
            saved += (g['worker_saving'] + g['owner_saving']) * dt
            retained += share * (g['earnings'] - g['dividend']) * dt
        equity = None if f['equity_value'] is None or first['equity_value'] is None else share * (f['equity_value'] - first['equity_value'])
        total = None if equity is None else liquid(f) - liquid(first) + equity + land(f) - land(first)
        out.append(dict(t=f['t'], saved=saved, retained=retained, marked=None if equity is None else equity - retained,
                        land=land(f) - land(first), change=total,
                        liquid_residual=liquid(f) - liquid(first) - saved))
    return out


def capital(run):
    """Tobin's q: what the market pays for the business against what its capital would cost to replace."""
    out = []
    for f in run['rows']:
        replacement = f['price'] * (f['private_capital'] + f['knowledge_capital'])
        net_worth = replacement - f['firm_net_debt']
        foresight = None if f['equity_value'] is None else (f['equity_value'] + f['firm_net_debt']) / replacement
        out.append(dict(t=f['t'], replacement=replacement, net_worth=net_worth, q_quoted=f['tobin_q'], q_foresight=foresight,
                        equity_q_quoted=None if f['market_value'] is None or net_worth <= 0 else f['market_value'] / net_worth,
                        equity_q_foresight=None if f['equity_value'] is None or net_worth <= 0 else f['equity_value'] / net_worth))
    return out


def _dcf(run, rate_shift=0., growth_shift=0.):
    value, reason = model.valuation(run['rows'], run['parameters'], run['shocks'], rate_shift, growth_shift)
    return (value['value'] if value else None), reason


def _bisect(function, low, high, target, steps=90):
    """Root of a monotone function on [low, high]; None when the target is not bracketed or a value is missing."""
    a, b = function(low), function(high)
    if a is None or b is None or not min(a, b) <= target <= max(a, b):
        return None
    rising = b > a
    for _ in range(steps):
        mid = (low + high) / 2
        v = function(mid)
        if v is None:
            return None
        if (v < target) == rising:
            low = mid
        else:
            high = mid
    return (low + high) / 2


def _premium_shift(run, target, rate_shift=0., scale=1.):
    """The uniform change in required return, on the path and at the horizon, that prices the path at target."""
    end = model.effective(run['parameters'], run['shocks'], run['rows'][-1]['t'])
    floor = end['terminal_growth'] - end['terminal_risk_free'] - end['terminal_equity_premium'] - rate_shift
    floor = max(floor, -1 - min(f['cost_of_equity'] for f in run['rows']) - rate_shift)
    return _bisect(lambda x: (lambda v: None if v is None else v * scale)(_dcf(run, rate_shift + x)[0]), floor + 1e-7, 1., target)


def _growth_shift(run, target, rate_shift=0., scale=1.):
    """The change in terminal growth that prices the path at target, searched across the model's whole domain."""
    end = model.effective(run['parameters'], run['shocks'], run['rows'][-1]['t'])
    g = end['terminal_growth']
    ceiling = min(end['terminal_roe'], end['terminal_risk_free'] + end['terminal_equity_premium'] + rate_shift) - g
    value = lambda y: (lambda v: None if v is None else v * scale)(_dcf(run, rate_shift, y)[0])
    grid = [(-g) + (ceiling - 1e-6 + g) * i / 200 for i in range(201)]
    known = [(y, value(y)) for y in grid]
    known = [(y, v) for y, v in known if v is not None]
    for (y0, v0), (y1, v1) in zip(known, known[1:]):
        if min(v0, v1) <= target <= max(v0, v1) and v0 != v1:
            return _bisect(value, y0, y1, target)
    return None


def equity_reading(run, t):
    """Opening-date bridge from the model's market value / GDP to the observed one, in a stated order."""
    f, p = run['rows'][0], run['parameters']
    end = model.effective(p, run['shocks'], run['rows'][-1]['t'])
    out = dict(model=dict(earnings_gdp=f['earnings'] / f['nominal_gdp'], cap_gdp=f['market_cap_gdp'], pe=f['pe'],
                          quoted_cap_gdp=f['quoted_cap_gdp'], quoted_pe=f['market_pe'], long_yield=f['risk_free_yield'],
                          premium=end['terminal_equity_premium'], growth=end['terminal_growth']),
               observed=dict(earnings_gdp=_value(t, 'profit_gdp'), cap_gdp=_value(t, 'equity_gdp'), long_yield=_value(t, 'nominal_10y'),
                             pe=None if _value(t, 'profit_gdp') is None or _value(t, 'equity_gdp') is None else _value(t, 'equity_gdp') / _value(t, 'profit_gdp')),
               steps=None, readings=None, reason=None)
    target, profits, long_yield = _value(t, 'equity_gdp'), _value(t, 'profit_gdp'), _value(t, 'nominal_10y')
    if run['valuation'] is None:
        out['reason'] = 'The model path has no foresight value: ' + (run['valuation_error'] or 'valuation unavailable.')
    elif target is None or profits is None:
        out['reason'] = 'The bridge needs an observed equity value / GDP and an observed profit share. Enter them on the tape.'
    elif f['earnings'] <= 0:
        out['reason'] = 'Opening model earnings are non-positive, so a profit-share step has no meaning.'
    if out['reason']:
        return out
    gdp, base = f['nominal_gdp'], run['valuation']['value']
    scale = profits / out['model']['earnings_gdp']
    v0 = base / gdp
    v1 = v0 * scale
    shift = 0. if long_yield is None else long_yield - f['risk_free_yield']
    shifted = base if long_yield is None else _dcf(run, shift)[0]
    if shifted is None:
        out['reason'] = 'At the observed long yield the horizon value is undefined: required return would not exceed terminal growth.'
        return out
    v2 = v1 * shifted / base
    out['steps'] = [dict(label='Model: foresight value / GDP', level=v0, change=None, kind='total'),
                    dict(label='Profits: observed share of GDP in place of the model’s', level=v1, change=v1 - v0, kind='economy'),
                    dict(label='Long yield: observed in place of the model’s', level=v2, change=None if long_yield is None else v2 - v1, kind='bonds'),
                    dict(label='Left for the risk premium and growth', level=target, change=target - v2, kind='equity'),
                    dict(label='Tape: equity market value / GDP', level=target, change=None, kind='total')]
    out['step_residual'] = (v1 - v0) + (v2 - v1) + (target - v2) - (target - v0)
    x = _premium_shift(run, target * gdp, shift, scale)
    y = _growth_shift(run, target * gdp, shift, scale)
    out['readings'] = dict(
        yield_shift=None if long_yield is None else shift,
        premium=None if x is None else end['terminal_equity_premium'] + x, premium_shift=x,
        growth=None if y is None else end['terminal_growth'] + y, growth_shift=y,
        profits=profits * target / v2,
        note='Each reading closes the last step alone, after profits and the long yield are taken from the tape. They are three ways to read one gap, not three gaps.')
    return out


def _mean(rows, key, horizon):
    total = 0.
    for a, b in zip(rows, rows[1:]):
        if b['t'] > horizon + 1e-9:
            break
        total += (a[key] + b[key]) / 2 * (b['t'] - a['t'])
    return total / horizon


def rates_reading(run, t, horizon=10):
    """The bond market against the model's own path: expected policy rate, inflation and the premium between."""
    rows, p = run['rows'], run['parameters']
    opening = model.effective(p, run['shocks'], 0)
    h = min(horizon, rows[-1]['t'])
    last = max(i for i, f in enumerate(rows) if f['t'] <= h + 1e-9)
    policy, inflation = _mean(rows, 'policy_rate', h), _mean(rows, 'inflation', h)
    growth = math.log(rows[last]['nominal_gdp'] / rows[0]['nominal_gdp']) / h
    m = dict(horizon=h, policy_now=rows[0]['policy_rate'], expected_policy=policy, expected_inflation=inflation,
             expected_real=policy - inflation, term_premium=opening['term_premium'] + opening['sovereign_spread'],
             long_yield=rows[0]['risk_free_yield'], nominal_growth=growth, growth_less_yield=growth - rows[0]['risk_free_yield'],
             credit_spread=opening['credit_spread'])
    nominal, real = _value(t, 'nominal_10y'), _value(t, 'real_10y')
    o = dict(policy_now=_value(t, 'policy_rate'), long_yield=nominal, real_yield=real,
             breakeven=None if nominal is None or real is None else nominal - real,
             credit_spread=_value(t, 'credit_spread'), inflation=_value(t, 'inflation'), nominal_growth=_value(t, 'nominal_growth'),
             growth_less_yield=None if nominal is None or _value(t, 'nominal_growth') is None else _value(t, 'nominal_growth') - nominal)
    gap = dict(term_premium=None if nominal is None else nominal - policy,
               real=None if real is None else real - (policy - inflation),
               inflation=None if o['breakeven'] is None else o['breakeven'] - inflation)
    gap['residual'] = None if None in gap.values() else gap['real'] + gap['inflation'] - gap['term_premium']
    note = None if rows[-1]['t'] >= horizon else f'The run is {h:g} years long, so the path average covers {h:g} of the bond’s {horizon} years.'
    return dict(model=m, observed=o, gap=gap, note=note)


_ANCHOR_CACHE = {}


def anchors(parameters, t):
    """Opening values that start a path from the tape. Each is explicit; the solved ones say what they solve.

    The answer depends only on the reference assumptions and the tape, so it is kept while a user moves the
    alternative's knobs: the solve costs a few hundred short runs and need not be repeated for each of them.
    """
    key = (tuple(sorted(model.validate(parameters).items())), tuple((k, v['value']) for k, v in sorted(t.items())))
    if key not in _ANCHOR_CACHE:
        if len(_ANCHOR_CACHE) >= 16:
            _ANCHOR_CACHE.clear()
        _ANCHOR_CACHE[key] = _anchors(parameters, t)
    return _ANCHOR_CACHE[key]


def _anchors(parameters, t):
    p = model.validate(parameters)
    out, trial = [], dict(p)

    def offer(key, value, basis):
        s = model.SCHEMA[key]
        if value is None:
            out.append(dict(parameter=key, current=p[key], value=None, basis=basis, status='unavailable', reason='The tape has no value for this.'))
        elif not s['minimum'] <= value <= s['maximum']:
            out.append(dict(parameter=key, current=p[key], value=value, basis=basis, status='unavailable',
                            reason=f"Outside the model’s range for this assumption ({s['minimum']} to {s['maximum']})."))
        else:
            out.append(dict(parameter=key, current=p[key], value=value, basis=basis, status='ready', reason=None))
            trial[key] = value

    policy, nominal = _value(t, 'policy_rate'), _value(t, 'nominal_10y')
    offer('policy_base', policy, 'Observed policy rate')
    offer('term_premium', None if nominal is None or policy is None else nominal - policy - p['sovereign_spread'],
          'Observed 10-year yield less the policy rate, so the model’s long yield opens at the observed one')
    offer('terminal_risk_free', nominal, 'Observed 10-year yield as the normalised risk-free rate')
    offer('credit_spread', _value(t, 'credit_spread'), 'Observed corporate spread')

    profits, target = _value(t, 'profit_gdp'), _value(t, 'equity_gdp')
    # Economy-wide operating surplus is larger than corporate profit by the property income earned outside
    # companies. The model holds that income as land rent, so it carries the profit anchor; moving the wage
    # share instead would be a different experiment. Paying more income to asset households raises spending,
    # so their spending share is solved with it to keep opening output at normal capacity use: the anchors
    # then start neither a boom nor a slump of their own.
    rent_basis = 'Solved: the property income earned outside companies (the model’s land rent share) at which opening after-tax corporate earnings / GDP equal the observed profit share'
    spend_basis = 'Solved with the rent share: asset households’ spending share at which opening output stays at normal capacity use, so the anchors start neither a boom nor a slump'
    if profits is None:
        offer('land_rent_share', None, rent_basis)
        offer('owner_mpc', None, spend_basis)
    else:
        def opening(**change):
            try:
                return model.simulate(dict(trial, years=1, dt=.25, **change), [])['rows'][0]
            except model.ModelError:
                return None
        share = lambda f: None if f is None else f['earnings'] / f['nominal_gdp']
        use = lambda f: None if f is None else f['utilisation']
        rent, spend = trial['land_rent_share'], trial['owner_mpc']
        high = min(model.SCHEMA['land_rent_share']['maximum'], trial['profit_share'] - 1e-6)
        low_mpc, high_mpc = model.SCHEMA['owner_mpc']['minimum'], model.SCHEMA['owner_mpc']['maximum']
        for _ in range(8):
            rent = _bisect(lambda x: share(opening(land_rent_share=x, owner_mpc=spend)), 0., high, profits, 34)
            if rent is None:
                break
            spend = _bisect(lambda x: use(opening(land_rent_share=rent, owner_mpc=x)), low_mpc, high_mpc, trial['normal_utilisation'], 34)
            if spend is None:
                break
            f = opening(land_rent_share=rent, owner_mpc=spend)
            if abs(share(f) - profits) < 1e-7 and abs(use(f) - trial['normal_utilisation']) < 1e-7:
                break
        f = None if rent is None or spend is None else opening(land_rent_share=rent, owner_mpc=spend)
        if f is None or abs(share(f) - profits) > 1e-5 or abs(use(f) - trial['normal_utilisation']) > 1e-5:
            reason = 'No rent share and spending share in the model’s range give the observed profit share at normal capacity use with these other assumptions.'
            out.append(dict(parameter='land_rent_share', current=p['land_rent_share'], value=None, basis=rent_basis, status='unavailable', reason=reason))
            out.append(dict(parameter='owner_mpc', current=p['owner_mpc'], value=None, basis=spend_basis, status='unavailable', reason=reason))
        else:
            offer('land_rent_share', rent, rent_basis)
            offer('owner_mpc', spend, spend_basis)

    basis = 'Solved: the equity risk premium, on the path and at the horizon, at which the reference foresight value / GDP equals the observed one'
    check = None
    try:
        run = model.simulate(trial, [])
    except model.ModelError as error:
        run, failure = None, str(error)
    if target is None:
        for key in ('equity_premium', 'terminal_equity_premium'):
            offer(key, None, basis)
    elif run is None or run['valuation'] is None:
        for key in ('equity_premium', 'terminal_equity_premium'):
            out.append(dict(parameter=key, current=p[key], value=None, basis=basis, status='unavailable',
                            reason='With the other anchors applied the reference path has no value: ' + (failure if run is None else run['valuation_error'])))
    else:
        x = _premium_shift(run, target * run['rows'][0]['nominal_gdp'])
        for key in ('equity_premium', 'terminal_equity_premium'):
            if x is None:
                out.append(dict(parameter=key, current=p[key], value=None, basis=basis, status='unavailable',
                                reason='No required return in the model’s domain prices the reference path at the observed value.'))
            else:
                offer(key, trial[key] + x, basis)
    if any(a['status'] == 'ready' for a in out):
        try:
            f = model.simulate(trial, [])['rows'][0]
            check = dict(earnings_gdp=f['earnings'] / f['nominal_gdp'], cap_gdp=f['market_cap_gdp'], long_yield=f['risk_free_yield'],
                         policy_rate=f['policy_rate'], utilisation=f['utilisation'])
        except model.ModelError as error:
            check = dict(error=str(error))
    return dict(items=out, check=check,
                note='Anchors change opening assumptions only. They do not fit behaviour, and the path after the opening date remains the model’s own.')


def build(result, snapshot=None, entered=None):
    """Everything the reconciliation view shows, for the reference and the alternative."""
    t = tape(snapshot, entered)
    out = dict(tape=t, fields=FIELDS, profit_labels=PROFIT_LABELS, cases={}, anchors=anchors(result['baseline']['parameters'], t),
               entered=validate_entered(entered))
    for key in ('baseline', 'scenario'):
        run = result[key]
        profits = [profit_sources(f) for f in run['rows']]
        wealth = wealth_bridge(run)
        equity = equity_reading(run, t)
        rates = rates_reading(run, t)
        out['cases'][key] = dict(
            profits=dict(parts=[x['parts'] for x in profits], earnings=[x['earnings'] for x in profits]),
            wealth=wealth, capital=capital(run), equity=equity, rates=rates,
            residuals=dict(profit_sources=max(abs(x['residual']) for x in profits),
                           liquid_wealth=max(abs(x['liquid_residual']) for x in wealth),
                           equity_steps=None if equity['steps'] is None else abs(equity['step_residual']),
                           fisher=None if rates['gap']['residual'] is None else abs(rates['gap']['residual'])))
    return out
