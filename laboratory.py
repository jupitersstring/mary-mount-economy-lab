# Copyright (c) 2026 the repository owner. All rights reserved. See LICENSE.
"""One analysed result for the UI, command-line exports and verification."""
import model
import finance
import archetypes
import reconcile
import dynamics


def analyse(parameters=None,shocks=None,issuer_settings=None,scenario_parameters=None,market=None,snapshot=None):
    reference=model.validate({} if parameters is None else parameters)
    alternative=model.validate(reference if scenario_parameters is None else scenario_parameters)
    if any(reference[k]!=alternative[k] for k in ('years','dt')):
        raise model.ModelError('Reference and alternative must use the same horizon and time step.')
    result=model.compare(reference,[])
    result['scenario']=model.simulate(alternative,shocks)
    result['sensitivity']=[]
    p=result['scenario']['parameters'];rows=result['scenario']['rows'];ss=result['scenario']['shocks']
    for rg in (-.01,0,.01):
        line=[]
        for rd in (-.01,0,.01):
            value,reason=model.valuation(rows,p,ss,rd,rg)
            line.append(dict(value=value['value'] if value else None,reason=reason,rate_shift=rd,growth_shift=rg))
        result['sensitivity'].append(line)
    p=finance.validate(issuer_settings)
    for key in ['baseline','scenario']:
        run=result[key]
        matrices=[model.transaction_matrix(f) for f in run['rows']]
        run['account_layout']=dict(columns=matrices[0]['columns'],labels=[r['label'] for r in matrices[0]['rows']])
        run['account_values']=[[r['values'] for r in m['rows']] for m in matrices]
        run['aggregate_finance']=finance.aggregate(run,p['revenue_to_value_added'])
        run['issuer']=finance.issuer(run,p)
    result['thought_experiments']=finance.thought_experiments(result['scenario'],p)
    result['monetary_plans']=finance.monetary_plans(result['scenario'],p)
    result['issuer_settings']=p
    result['reconciliation']=reconcile.build(result,snapshot,market,p['revenue_to_value_added'])
    result['dynamics']=dict(loops=dynamics.knockout(result['scenario']))
    result['version']=model.VERSION
    return result


# What the comparison of money constitutions carries for each regime: prices and quantities, nominal and real.
COMPARED = ('price', 'inflation', 'real_gdp', 'nominal_gdp', 'utilisation', 'policy_rate', 'real_policy_rate', 'real_lending_rate',
            'money_stock', 'base_money', 'money_multiplier', 'money_velocity', 'real_balances', 'money_wage', 'labour_productivity',
            'markup', 'wage_share', 'earnings', 'real_earnings', 'market_value', 'real_market_value', 'quoted_cap_gdp', 'net_exports',
            'firm_net_debt', 'government_debt')


def constitutions(parameters=None,shocks=None,ids=None):
    """The same economy and the same experiment under each money constitution, side by side. A regime is laid over
    the given parameters at full strength. One that cannot run is reported with its reason, not left out."""
    base=model.validate({} if parameters is None else parameters)
    chosen=list(archetypes.CONSTITUTIONS if ids is None else ids)
    if not chosen or len(chosen)>12 or len(set(chosen))!=len(chosen):
        raise model.ModelError('Compare between one and twelve different regimes.')
    out=[];times=None
    for name in chosen:
        try:blended=archetypes.blend(base,name,1)
        except ValueError as error:raise model.ModelError(str(error))
        item=dict(id=name,name=blended['archetype']['name'],error=None,series=None,prices=None,quantities=None,accounting_pass=None)
        try:run=model.simulate(blended['parameters'],shocks)
        except model.ModelError as error:item['error']=str(error)
        else:
            rows=run['rows'];times=[f['t'] for f in rows]
            item.update(series={k:[f[k] for f in rows] for k in COMPARED},prices=reconcile.prices(run),
                        quantities=reconcile.quantities(run)['rows'],accounting_pass=run['diagnostics']['accounting_pass'],
                        warnings=run['warnings'])
        out.append(item)
    return dict(t=times,regimes=out,keys=list(COMPARED),cost_labels=reconcile.COST_LABELS,money_labels=reconcile.MONEY_LABELS,
                quantity_labels=reconcile.QUANTITY_LABELS,version=model.VERSION)


def catalogue():
    return dict(archetypes=archetypes.ARCHETYPES,meta=archetypes.META,
                experiments=[dict(id=k,name=v) for k,v in archetypes.EXPERIMENTS],issuer_schema=finance.SCHEMA,issuer_defaults=finance.validate(),
                market_fields=reconcile.FIELDS,constitutions=list(archetypes.CONSTITUTIONS))
