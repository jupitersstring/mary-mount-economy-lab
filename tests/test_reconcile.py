import copy
import json
import math
from pathlib import Path
import random
import sys
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import data_adapter
import laboratory
import model
import reconcile

PULSE=[dict(parameter='government_share',amount=.02,start=2,end=5,shape='pulse')]
MARKET_KEYS={'market_value','perceived_earnings','perceived_growth','market_pe','quoted_cap_gdp','tobin_q','valuation_gap','portfolio_value','equity_money_ratio','real_market_value'}


def series(key,observations):
    return dict(series_id=key,observations=[dict(date=d,period=p,value=v) for d,p,v in observations])


def snapshot(**drop):
    data=dict(series=[
        series('GDP',[('2026-07-01','Q3 2026',33000.),('2026-04-01','Q2 2026',32500.),('2025-07-01','Q3 2025',31000.)]),
        series('GDPDEF',[('2026-07-01','Q3 2026',134.),('2025-07-01','Q3 2025',130.)]),
        series('NCBEILQ027S',[('2026-07-01','Q3 2026',82500000.),('2026-04-01','Q2 2026',80000000.)]),
        series('TNWMVBSNNCB',[('2026-07-01','Q3 2026',41250000.)]),
        series('NFCPATAX',[('2026-07-01','Q3 2026',2970.)]),
        series('GS10',[('2026-11-01','Nov 2026',5.),('2026-10-01','Oct 2026',5.1)]),
        series('FII10',[('2026-11-01','Nov 2026',2.75)]),
        series('FEDFUNDS',[('2026-11-01','Nov 2026',3.9)]),
        series('BAA10YM',[('2026-11-01','Nov 2026',1.5)])])
    data['series']=[s for s in data['series'] if s['series_id'] not in drop]
    return data


class QuoteTests(unittest.TestCase):
    def test_a_passive_quote_leaves_every_real_path_unchanged(self):
        a=model.simulate({},PULSE)
        b=model.simulate(dict(market_delay=2,market_extrapolation=1,market_duration=30,earnings_perception_delay=3,growth_perception_delay=6),PULSE)
        for x,y in zip(a['rows'],b['rows']):
            for k in x:
                if k not in MARKET_KEYS:self.assertEqual(x[k],y[k],k)
        self.assertTrue(any(x['market_value']!=y['market_value'] for x,y in zip(a['rows'],b['rows'])))

    def test_opening_quote_is_the_normalised_multiple_on_opening_earnings(self):
        f=model.simulate({},[])['rows'][0]
        anchor=model.market_anchor(model.DEFAULTS)
        self.assertAlmostEqual(f['cost_of_equity'],anchor['required'])
        self.assertAlmostEqual(f['market_value'],f['earnings']*anchor['multiple'],places=9)
        self.assertAlmostEqual(f['tobin_q'],(f['market_value']+f['firm_net_debt'])/(f['price']*f['private_capital']),places=12)

    def test_a_higher_required_return_lowers_the_quote(self):
        low=model.simulate({},[])['rows'];high=model.simulate({},[dict(parameter='equity_premium',amount=.02,start=2,end=5,shape='step')])['rows']
        self.assertEqual(low[8]['market_value'],high[8]['market_value'])
        self.assertLess(high[40]['market_value'],low[40]['market_value'])

    def test_feedback_keeps_every_account_closed_and_changes_the_economy(self):
        off=model.simulate(dict(worker_equity_fraction=.2),PULSE)
        on=model.simulate(dict(worker_equity_fraction=.2,equity_wealth_mpc=.02,q_investment_response=.5),PULSE)
        self.assertTrue(on['diagnostics']['accounting_pass'])
        for f in on['rows'][::10]:
            m=model.transaction_matrix(f)
            self.assertLess(max(abs(x) for x in m['column_sums']),1e-9);self.assertLess(m['max_row_error'],1e-9)
            self.assertAlmostEqual(f['equity_spending'],.02*f['market_value'],places=9)
        self.assertGreater(on['rows'][0]['real_gdp'],off['rows'][0]['real_gdp'])
        self.assertTrue(any('feeds back' in w for w in on['warnings']))
        self.assertFalse(any('feeds back' in w for w in off['warnings']))

    def test_public_equity_does_not_spend_from_the_quote(self):
        f=model.simulate(dict(public_equity_fraction=.5,equity_wealth_mpc=.02),[])['rows'][5]
        self.assertAlmostEqual(f['equity_spending'],.02*.5*f['market_value'],places=9)

    def test_a_quote_without_a_normalised_multiple_is_withheld_not_invented(self):
        r=model.simulate(dict(terminal_growth=.07,terminal_risk_free=.02,terminal_equity_premium=.01),[])
        self.assertTrue(all(f['market_value'] is None and f['tobin_q'] is None and f['valuation_gap'] is None for f in r['rows']))
        self.assertIn('normalised multiple',r['market_error'])
        self.assertTrue(r['diagnostics']['accounting_pass'])
        with self.assertRaises(model.ModelError):
            model.simulate(dict(terminal_growth=.07,terminal_risk_free=.02,terminal_equity_premium=.01,equity_wealth_mpc=.01),[])


class IdentityTests(unittest.TestCase):
    def test_profit_sources_close_across_institutions_and_random_cases(self):
        rng=random.Random(11)
        cases=[dict(land_rent_share=.08,land_tax=.3,public_land_fraction=.2,worker_land_fraction=.3,public_equity_fraction=.2,worker_equity_fraction=.2,
                    household_debt=40,household_credit_growth=.04,net_export_share=-.03,pension_share=.04,wealth_tax=.01,reserve_backing=.5,
                    equity_wealth_mpc=.01,q_investment_response=.3)]
        # Short horizons, as in the accounting tests: some of these economies leave the model's domain later on.
        cases+=[dict(years=4,profit_share=rng.uniform(.3,.4),worker_mpc=rng.uniform(.8,.95),owner_mpc=rng.uniform(.35,.6),government_share=rng.uniform(.17,.23),
                     net_export_share=rng.uniform(-.03,.03),payout=rng.uniform(.2,.9),corporate_tax=rng.uniform(.1,.3)) for _ in range(12)]
        for c in cases:
            run=model.simulate(c,PULSE if 'years' not in c else [dict(parameter='government_share',amount=.02,start=1,end=3,shape='pulse')])
            for f in run['rows']:
                x=reconcile.profit_sources(f)
                self.assertLess(abs(x['residual']),1e-9)
                self.assertEqual(len(x['parts']),len(reconcile.PROFIT_LABELS))

    def test_wealth_change_is_saving_retention_and_marks_and_nothing_else(self):
        run=model.simulate(dict(household_debt=40,household_credit_growth=.04,land_rent_share=.05,worker_equity_fraction=.2,public_equity_fraction=.1),PULSE)
        rows=run['rows']
        for f,w in zip(rows,reconcile.wealth_bridge(run)):
            self.assertLess(abs(w['liquid_residual']),1e-9)
            total=f['worker_total_wealth']+f['owner_total_wealth']-rows[0]['worker_total_wealth']-rows[0]['owner_total_wealth']
            self.assertAlmostEqual(w['change'],total,places=8)
            self.assertAlmostEqual(w['saved']+w['retained']+w['marked']+w['land'],w['change'],places=8)

    def test_wealth_marks_are_withheld_when_the_path_has_no_value(self):
        run=model.simulate(dict(terminal_growth=.07,terminal_risk_free=.02,terminal_equity_premium=.01),[])
        w=reconcile.wealth_bridge(run)[-1]
        self.assertIsNone(w['marked']);self.assertIsNone(w['change']);self.assertGreater(abs(w['saved']),0)

    def test_fisher_split_sums_to_the_term_premium(self):
        run=model.simulate({},PULSE);t=reconcile.tape(snapshot())
        r=reconcile.rates_reading(run,t)
        self.assertAlmostEqual(r['gap']['real']+r['gap']['inflation'],r['gap']['term_premium'],places=14)
        self.assertAlmostEqual(r['gap']['term_premium'],.05-r['model']['expected_policy'],places=14)
        self.assertAlmostEqual(r['observed']['breakeven'],.05-.0275,places=14)
        self.assertIsNone(r['note'])
        short=reconcile.rates_reading(model.simulate(dict(years=4),[]),t)
        self.assertEqual(short['model']['horizon'],4);self.assertIn('4 of the bond',short['note'])

    def test_missing_yields_leave_the_split_unknown(self):
        r=reconcile.rates_reading(model.simulate({},[]),reconcile.tape(snapshot(FII10=1)))
        self.assertIsNotNone(r['gap']['term_premium']);self.assertIsNone(r['gap']['real']);self.assertIsNone(r['gap']['inflation']);self.assertIsNone(r['gap']['residual'])


class TapeTests(unittest.TestCase):
    def test_ratios_use_one_date_and_stated_units(self):
        t=reconcile.from_snapshot(snapshot())
        self.assertAlmostEqual(t['equity_gdp']['value'],82500000*.001/33000);self.assertEqual(t['equity_gdp']['as_of'],'Q3 2026')
        self.assertAlmostEqual(t['profit_gdp']['value'],2970/33000)
        self.assertAlmostEqual(t['equity_q']['value'],2.)
        self.assertAlmostEqual(t['nominal_10y']['value'],.05);self.assertAlmostEqual(t['real_10y']['value'],.0275)
        self.assertAlmostEqual(t['inflation']['value'],134/130-1);self.assertAlmostEqual(t['nominal_growth']['value'],33000/31000-1)
        self.assertEqual(t['policy_rate']['status'],'observed')

    def test_a_ratio_never_mixes_quarters(self):
        s=snapshot();s['series'][2]['observations']=s['series'][2]['observations'][1:]
        t=reconcile.from_snapshot(s)
        self.assertAlmostEqual(t['equity_gdp']['value'],80000000*.001/32500);self.assertEqual(t['equity_gdp']['as_of'],'Q2 2026')

    def test_missing_series_stay_missing(self):
        t=reconcile.from_snapshot(snapshot(NCBEILQ027S=1,FEDFUNDS=1))
        for k in ('equity_gdp','equity_q','policy_rate'):
            self.assertIsNone(t[k]['value']);self.assertEqual(t[k]['status'],'missing')
        self.assertTrue(all(v['value'] is None for v in reconcile.from_snapshot(None).values()))

    def test_typed_figures_replace_and_are_marked(self):
        t=reconcile.tape(snapshot(),dict(nominal_10y=.04,source='Desk note',as_of='22 Dec 2026'))
        self.assertEqual(t['nominal_10y'],dict(value=.04,as_of='22 Dec 2026',source='Desk note',status='entered'))
        self.assertEqual(t['real_10y']['status'],'observed')
        self.assertEqual(reconcile.tape(None,dict(equity_gdp=2.))['equity_gdp']['as_of'],'Date not stated')

    def test_typed_figures_are_validated(self):
        for bad in ([1],dict(unknown=1),dict(equity_gdp=float('nan')),dict(equity_gdp=True),dict(profit_gdp=2),dict(source='x'*181),dict(nominal_10y='4')):
            with self.assertRaises(ValueError):reconcile.validate_entered(bad)
        self.assertEqual(reconcile.validate_entered(dict(equity_gdp=None)),{})

    def test_unread_market_series_do_not_lose_the_core_snapshot(self):
        def fake(key):
            if key in ('FII10','BAA10YM'):raise OSError('unreachable')
            return dict(series_id=key,observations=[dict(date='2026-07-01',period='Q3 2026',value=100.)])
        import tempfile
        with tempfile.TemporaryDirectory() as d,patch.object(data_adapter,'fetch_series',fake):
            out=data_adapter.refresh(Path(d)/'s.json')
        self.assertEqual(sorted(out['unread']),['BAA10YM','FII10'])
        self.assertEqual(len(out['series']),len(data_adapter.SERIES)-2)
        self.assertIsNone(reconcile.from_snapshot(out)['real_10y']['value'])

    def test_a_failed_core_series_still_fails_the_refresh(self):
        def fake(key):
            if key=='GDP':raise ValueError('format changed')
            return dict(series_id=key,observations=[dict(date='2026-07-01',period='Q3 2026',value=100.)])
        import tempfile
        with tempfile.TemporaryDirectory() as d,patch.object(data_adapter,'fetch_series',fake):
            with self.assertRaises(ValueError):data_adapter.refresh(Path(d)/'s.json')
            self.assertFalse((Path(d)/'s.json').exists())


class ReadingTests(unittest.TestCase):
    def setUp(self):
        self.run=model.simulate({},PULSE);self.tape=reconcile.tape(snapshot())

    def test_bridge_steps_sum_to_the_whole_gap(self):
        e=reconcile.equity_reading(self.run,self.tape);s=e['steps']
        self.assertAlmostEqual(sum(x['change'] for x in s[1:4]),s[4]['level']-s[0]['level'],places=12)
        self.assertAlmostEqual(s[1]['level'],s[0]['level']*e['observed']['earnings_gdp']/e['model']['earnings_gdp'],places=12)
        self.assertAlmostEqual(s[4]['level'],2.5);self.assertAlmostEqual(e['observed']['pe'],2.5/.09)
        self.assertLess(s[2]['change'],0)

    def test_each_reading_alone_reprices_the_path_at_the_tape(self):
        e=reconcile.equity_reading(self.run,self.tape);r=e['readings'];f=self.run['rows'][0]
        scale=e['observed']['earnings_gdp']/e['model']['earnings_gdp'];target=2.5*f['nominal_gdp']
        a,_=model.valuation(self.run['rows'],self.run['parameters'],self.run['shocks'],r['yield_shift']+r['premium_shift'])
        self.assertAlmostEqual(a['value']*scale/target,1,places=8)
        b,_=model.valuation(self.run['rows'],self.run['parameters'],self.run['shocks'],r['yield_shift'],r['growth_shift'])
        self.assertAlmostEqual(b['value']*scale/target,1,places=8)
        self.assertAlmostEqual(e['steps'][2]['level']*r['profits']/e['observed']['earnings_gdp'],2.5,places=12)
        self.assertAlmostEqual(r['premium'],model.DEFAULTS['terminal_equity_premium']+r['premium_shift'])

    def test_without_a_long_yield_the_step_is_unknown_and_the_bridge_still_closes(self):
        e=reconcile.equity_reading(self.run,reconcile.tape(snapshot(GS10=1,FII10=1)))
        self.assertIsNone(e['steps'][2]['change']);self.assertIsNone(e['readings']['yield_shift'])
        self.assertAlmostEqual(e['steps'][1]['change']+e['steps'][3]['change'],e['steps'][4]['level']-e['steps'][0]['level'],places=12)

    def test_missing_market_value_or_profits_withhold_the_bridge(self):
        for drop in ('NCBEILQ027S','NFCPATAX'):
            e=reconcile.equity_reading(self.run,reconcile.tape(snapshot(**{drop:1})))
            self.assertIsNone(e['steps']);self.assertIsNone(e['readings']);self.assertIn('Enter them on the tape',e['reason'])

    def test_an_unpriceable_path_is_reported(self):
        e=reconcile.equity_reading(model.simulate(dict(terminal_growth=.07,terminal_risk_free=.02,terminal_equity_premium=.01),[]),self.tape)
        self.assertIsNone(e['steps']);self.assertIn('no foresight value',e['reason'])

    def test_a_price_no_growth_can_reach_has_no_growth_reading(self):
        # Even at zero terminal growth the dividends of the explicit years are worth more than this price.
        e=reconcile.equity_reading(self.run,reconcile.tape(snapshot(),dict(equity_gdp=.5)))
        self.assertIsNone(e['readings']['growth']);self.assertGreater(e['readings']['premium'],.045)
        # A price below anything a required return can reach has neither; the profit reading is plain arithmetic.
        e=reconcile.equity_reading(self.run,reconcile.tape(snapshot(),dict(equity_gdp=.05)))
        self.assertIsNone(e['readings']['growth']);self.assertIsNone(e['readings']['premium']);self.assertGreater(e['readings']['profits'],0)


class AnchorTests(unittest.TestCase):
    def test_anchors_open_the_reference_on_the_tape_at_normal_capacity_use(self):
        t=reconcile.tape(snapshot());a=reconcile.anchors({},t)
        self.assertTrue(all(x['status']=='ready' for x in a['items']),[x for x in a['items'] if x['status']!='ready'])
        cfg={x['parameter']:x['value'] for x in a['items']}
        self.assertEqual(set(cfg),{'policy_base','term_premium','terminal_risk_free','credit_spread','land_rent_share','owner_mpc','equity_premium','terminal_equity_premium'})
        run=model.simulate(cfg,[]);f=run['rows'][0]
        self.assertAlmostEqual(f['earnings']/f['nominal_gdp'],.09,places=5)
        self.assertAlmostEqual(f['utilisation'],model.DEFAULTS['normal_utilisation'],places=5)
        self.assertAlmostEqual(f['market_cap_gdp'],2.5,places=5)
        self.assertAlmostEqual(f['risk_free_yield'],.05,places=12);self.assertAlmostEqual(f['policy_rate'],.039,places=12)
        self.assertAlmostEqual(a['check']['cap_gdp'],2.5,places=5)
        again=reconcile.equity_reading(run,t)
        self.assertLess(max(abs(s['change']) for s in again['steps'][1:4]),1e-4)
        self.assertTrue(model.simulate(cfg,PULSE)['diagnostics']['accounting_pass'])

    def test_anchors_do_not_alter_the_case_they_are_offered_for(self):
        p=dict(model.DEFAULTS);before=copy.deepcopy(p);reconcile.anchors(p,reconcile.tape(snapshot()));self.assertEqual(p,before)

    def test_a_missing_figure_offers_no_anchor(self):
        a=reconcile.anchors({},reconcile.tape(snapshot(FEDFUNDS=1,NCBEILQ027S=1)))
        status={x['parameter']:x['status'] for x in a['items']}
        for k in ('policy_base','term_premium','equity_premium','terminal_equity_premium'):self.assertEqual(status[k],'unavailable')
        for k in ('terminal_risk_free','credit_spread','land_rent_share','owner_mpc'):self.assertEqual(status[k],'ready')
        self.assertIsNone(reconcile.anchors({},reconcile.tape(None))['check'])

    def test_an_out_of_range_anchor_is_reported_not_clipped(self):
        a=reconcile.anchors({},reconcile.tape(snapshot(),dict(policy_rate=.2)))
        item=next(x for x in a['items'] if x['parameter']=='policy_base')
        self.assertEqual(item['status'],'unavailable');self.assertEqual(item['value'],.2);self.assertIn('Outside the model',item['reason'])

    def test_an_unreachable_profit_share_is_reported(self):
        a=reconcile.anchors({},reconcile.tape(snapshot(),dict(profit_gdp=.3)))
        status={x['parameter']:x for x in a['items']}
        self.assertEqual(status['land_rent_share']['status'],'unavailable');self.assertEqual(status['owner_mpc']['status'],'unavailable')
        self.assertIsNone(status['land_rent_share']['value'])


class LaboratoryTests(unittest.TestCase):
    def test_the_analysed_result_carries_a_closed_reconciliation(self):
        r=laboratory.analyse({},PULSE,None,None,dict(nominal_10y=.045),snapshot())['reconciliation']
        self.assertEqual(r['tape']['nominal_10y']['status'],'entered');self.assertEqual(r['entered'],dict(nominal_10y=.045))
        for case in ('baseline','scenario'):
            c=r['cases'][case]
            self.assertLess(c['residuals']['profit_sources'],1e-9);self.assertLess(c['residuals']['liquid_wealth'],1e-9)
            self.assertLess(c['residuals']['equity_steps'],1e-12);self.assertLess(c['residuals']['fisher'],1e-12)
            self.assertEqual(len(c['profits']['parts']),len(c['wealth']));self.assertEqual(len(c['capital']),len(c['wealth']))
        json.dumps(r,allow_nan=False)

    def test_without_a_snapshot_the_view_is_empty_not_wrong(self):
        r=laboratory.analyse({},[],None,None,None,None)['reconciliation']
        self.assertTrue(all(v['status']=='missing' for v in r['tape'].values()))
        self.assertIsNone(r['cases']['baseline']['equity']['steps'])
        self.assertLess(r['cases']['baseline']['residuals']['profit_sources'],1e-9)
        self.assertTrue(all(x['status']=='unavailable' for x in r['anchors']['items']))

    def test_capital_reads_q_from_the_rows(self):
        run=model.simulate({},[]);c=reconcile.capital(run)[0];f=run['rows'][0]
        self.assertAlmostEqual(c['q_quoted'],f['tobin_q']);self.assertAlmostEqual(c['equity_q_foresight'],f['equity_value']/(c['replacement']-f['firm_net_debt']))
        self.assertTrue(math.isfinite(c['q_foresight']))


if __name__=='__main__':unittest.main()
