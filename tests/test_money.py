# Copyright (c) 2026 the repository owner. All rights reserved. See LICENSE.
"""Money constitutions: an outside base, sound finance, the price-specie flow, and the two readings of the price level."""
import math
import os
import sys
import unittest

sys.path.insert(0,os.path.join(os.path.dirname(__file__),'..'))
import archetypes
import dynamics
import laboratory
import model
import reconcile

HARD=('gold','token','fullreserve','specie','narrow')
regime=lambda name,**more:dict(next(a for a in archetypes.ARCHETYPES if a['id']==name)['values'],**more)
step=lambda key,amount,start=2:[dict(parameter=key,amount=amount,start=start,end=5,shape='step')]


class ConstitutionTests(unittest.TestCase):
    def test_each_hard_money_regime_opens_in_a_stationary_state(self):
        # the rule the regimes' numbers were chosen by: normal capacity use, a balanced budget, businesses neither
        # borrowing nor hoarding, prices moving at the trend expectations lean on, the short rate where it starts
        for name in HARD:
            with self.subTest(regime=name):
                p=regime(name);f=model.simulate(p)['rows'][0]
                self.assertAlmostEqual(f['utilisation'],.95,delta=.001)
                self.assertAlmostEqual(f['deficit'],0,places=9)
                self.assertAlmostEqual(f['firm_net_lending'],0,delta=.02)
                self.assertAlmostEqual(f['inflation'],p['inflation_target'],delta=.0005)
                self.assertEqual(f['policy_rate'],p['policy_base']);self.assertEqual(f['money_rate_premium'],0)

    def test_every_experiment_runs_under_every_hard_money_regime_with_closed_accounts(self):
        for name in HARD:
            for experiment,_ in archetypes.EXPERIMENTS:
                with self.subTest(regime=name,experiment=experiment):
                    r=model.simulate(regime(name),archetypes.experiment(experiment))
                    self.assertTrue(r['diagnostics']['accounting_pass'])
                    m=[model.transaction_matrix(f) for f in r['rows'][::24]]
                    self.assertLess(max(x['max_row_error'] for x in m),1e-9)
                    self.assertLess(max(abs(v) for x in m for v in x['column_sums']),1e-9)

    def test_without_a_base_nothing_changes_and_no_base_figure_is_invented(self):
        plain=model.simulate()['rows']
        for f in plain:
            self.assertIsNone(f['base_money']);self.assertIsNone(f['money_multiplier']);self.assertIsNone(f['reserve_tightness'])
            self.assertEqual(f['money_rate_premium'],0);self.assertEqual(f['base_issue'],0);self.assertEqual(f['levy_w']+f['levy_o'],0)
            self.assertAlmostEqual(f['money_stock'],f['deposits'],places=9);self.assertEqual(f['markup_inflation'],0)
        # a run on reserves, or new base, is no event where money is bank credit alone
        for name in ('run','discovery'):
            other=model.simulate({},archetypes.experiment(name))['rows']
            self.assertTrue(all(x[k]==y[k] for x,y in zip(plain,other) for k in ('real_gdp','price','policy_rate','deposits')))
        for key in ('reserve_response','liquidity_response'):
            with self.assertRaisesRegex(model.ModelError,'settlement asset'):model.simulate({key:.1})

    def test_the_base_is_the_banks_settlement_asset_and_money_is_built_on_it(self):
        r=model.simulate(regime('gold'))
        for f in r['rows']:
            self.assertEqual(f['base_money'],f['net_foreign_assets'])
            self.assertAlmostEqual(f['money_stock'],f['net_foreign_assets']+f['government_debt']+max(f['firm_net_debt'],0)+f['household_debt'],places=9)
            self.assertAlmostEqual(f['money_multiplier']*f['base_money'],f['money_stock'],places=9)
            self.assertAlmostEqual(f['money_stock']*f['money_velocity'],f['nominal_gdp'],places=9)
            self.assertAlmostEqual(f['bank_residual'],0,places=8)
        # the mines add to the base and to asset households' deposits, and nothing else moves it in a closed economy
        dt=r['parameters']['dt'];rows=r['rows']
        for a,b in zip(rows,rows[1:]):self.assertAlmostEqual(b['base_money']-a['base_money'],a['base_issue']*dt,places=10)
        self.assertAlmostEqual(rows[0]['base_issue'],.015*60)

    def test_new_base_is_wealth_its_holders_did_not_save(self):
        run=model.simulate(regime('gold'),archetypes.experiment('discovery'));rows=run['rows'];bridge=reconcile.wealth_bridge(run)
        for f,w in zip(rows,bridge):
            self.assertLess(abs(w['liquid_residual']),1e-9)
            self.assertAlmostEqual(w['saved']+w['issued']+w['retained']+w['marked']+w['land'],w['change'],places=8)
        self.assertAlmostEqual(bridge[-1]['issued'],rows[-1]['base_money']-rows[0]['base_money'],places=8)
        self.assertEqual(reconcile.wealth_bridge(model.simulate())[-1]['issued'],0)

    def test_full_reserve_money_never_exceeds_or_falls_short_of_its_base(self):
        for name in ('fullreserve','narrow'):
            for f in model.simulate(regime(name),archetypes.experiment('fiscal'))['rows']:
                self.assertAlmostEqual(f['money_multiplier'],1,places=12);self.assertAlmostEqual(f['money_stock'],f['base_money'],places=9)
        # narrow: the credit sits outside the bank and is not money; full reserve: there is none
        narrow=model.simulate(regime('narrow'))['rows'][0];full=model.simulate(regime('fullreserve'))['rows'][0]
        self.assertEqual(narrow['money_stock'],80);self.assertEqual(narrow['deposits'],200);self.assertEqual(full['firm_net_debt'],0)

    def test_sound_finance_balances_the_budget_by_a_levy_on_incomes(self):
        r=model.simulate(dict(budget_balance_rule=1),archetypes.experiment('fiscal'))
        for f in r['rows']:
            self.assertAlmostEqual(f['deficit'],0,places=9);self.assertAlmostEqual(f['government_debt'],80,places=8)
            self.assertGreater(f['levy_w'],0);self.assertGreater(f['levy_o'],0)
        self.assertTrue(r['diagnostics']['accounting_pass'])
        half=model.simulate(dict(budget_balance_rule=.5))['rows'][0];none=model.simulate()['rows'][0]
        self.assertLess(half['deficit'],none['deficit']);self.assertGreater(half['deficit'],0)
        self.assertAlmostEqual(half['levy_w']+half['levy_o'],half['deficit'],places=9)  # half closed, half left

    def test_a_run_raises_the_short_rate_and_new_base_lowers_it(self):
        calm=model.simulate(regime('gold'))['rows']
        run=model.simulate(regime('gold'),archetypes.experiment('run'))['rows']
        found=model.simulate(regime('gold'),archetypes.experiment('discovery'))['rows']
        at=lambda rows,t:next(f for f in rows if f['t']==t)
        self.assertGreater(at(run,2)['reserve_tightness'],.2);self.assertAlmostEqual(at(calm,2)['reserve_tightness'],at(calm,2)['money_multiplier']/at(calm,0)['money_multiplier']-1)
        self.assertGreater(at(run,4)['policy_rate'],at(calm,4)['policy_rate']+.02)
        self.assertLess(at(run,6)['real_gdp'],at(calm,6)['real_gdp']);self.assertLess(at(run,8)['price'],at(calm,8)['price'])
        self.assertGreater(at(found,5)['base_money'],at(calm,5)['base_money']*1.1)
        self.assertGreater(at(found,10)['price'],at(calm,10)['price']);self.assertGreater(at(found,5)['money_stock'],at(calm,5)['money_stock'])

    def test_specie_flows_bring_home_prices_to_the_path_of_prices_abroad(self):
        p=regime('specie');r=model.simulate(p);rows=r['rows'];dt=p.get('dt',.125)
        for a,b in zip(rows,rows[1:]):self.assertAlmostEqual(b['base_money']-a['base_money'],a['net_exports']*dt,places=9)
        self.assertAlmostEqual(rows[-1]['inflation'],p['foreign_inflation'],delta=.002)
        # dearer goods at home sell less abroad, and the base drains
        dear=model.simulate(p,step('foreign_inflation',-.02))['rows']
        self.assertLess(dear[-1]['net_exports']/dear[-1]['nominal_gdp'],rows[-1]['net_exports']/rows[-1]['nominal_gdp'])
        self.assertLess(dear[-1]['base_money'],rows[-1]['base_money']);self.assertLess(dear[-1]['price'],rows[-1]['price'])
        closed=model.simulate(regime('fullreserve'))['rows']
        self.assertTrue(all(f['net_exports']==0 and f['base_money']==200 for f in closed))

    def test_a_falling_markup_lowers_prices_only_where_it_is_passed_on(self):
        cut=step('profit_share',-.03)
        kept=model.simulate({},cut)['rows'];passed=model.simulate(dict(markup_price_response=1),cut)['rows']
        i=next(n for n,f in enumerate(kept) if f['t']==2)
        self.assertEqual(kept[i]['markup_inflation'],0);self.assertLess(passed[i]['markup_inflation'],-.01)
        self.assertAlmostEqual(passed[i]['inflation']-kept[i]['inflation'],passed[i]['markup_inflation'],places=12)
        self.assertLess(passed[i+16]['price'],kept[i+16]['price'])
        self.assertTrue(model.simulate(dict(markup_price_response=1),cut)['diagnostics']['accounting_pass'])


class PriceReadingTests(unittest.TestCase):
    def test_both_readings_of_the_price_level_close_in_every_regime(self):
        for name in ('reference',)+HARD+('fisher','keen'):
            with self.subTest(regime=name):
                run=model.simulate(regime(name),archetypes.experiment('competition'))
                for x in reconcile.prices(run):
                    for part in (x['since'],x['year']):
                        if part is None:continue
                        self.assertAlmostEqual(part['price'],sum(part['costs']),places=12)
                        self.assertAlmostEqual(part['price'],sum(part['money']),places=12)
                        if part['base'] is not None:self.assertAlmostEqual(part['money'][0],sum(part['base']),places=12)
                last=run['rows'][-1];first=run['rows'][0]
                self.assertAlmostEqual(reconcile.prices(run)[-1]['since']['price'],math.log(last['price']/first['price']),places=14)
                self.assertAlmostEqual(last['money_wage']/last['labour_productivity']*last['markup'],last['price'],places=12)
                self.assertAlmostEqual(last['unit_labour_cost']*last['markup'],last['price'],places=12)

    def test_the_first_year_has_no_annual_reading_and_a_base_reading_needs_a_base(self):
        plain=reconcile.prices(model.simulate());gold=reconcile.prices(model.simulate(regime('gold')))
        self.assertTrue(all(x['year'] is None for x in plain[:8]));self.assertIsNotNone(plain[8]['year'])
        self.assertTrue(all(x['since']['base'] is None for x in plain));self.assertIsNotNone(gold[-1]['since']['base'])

    def test_on_a_fixed_base_productivity_shows_in_prices_and_on_credit_money_in_money_wages(self):
        fast=archetypes.experiment('productivity')
        specie=reconcile.prices(model.simulate(regime('specie'),fast))[-1]['since']
        credit=reconcile.prices(model.simulate({},fast))[-1]['since']
        self.assertLess(specie['price'],-.3);self.assertLess(abs(specie['costs'][0]),.02)   # money wages flat, prices fall
        self.assertGreater(credit['costs'][0],.4);self.assertGreater(credit['price'],0)        # money wages rise, prices do not fall
        self.assertLess(abs(specie['costs'][1]-credit['costs'][1]),.05)                       # much the same gain in output per hour

    def test_production_is_technology_capital_labour_and_capacity_in_use(self):
        run=model.simulate(regime('gold'),archetypes.experiment('fiscal'));q=reconcile.quantities(run)
        self.assertLess(q['residual'],1e-12)
        for x,f in zip(q['rows'],run['rows']):
            self.assertAlmostEqual(sum(x['parts']),x['output'],places=12)
            self.assertAlmostEqual(x['output'],math.log(f['real_gdp']/run['rows'][0]['real_gdp']),places=13)
        technique=reconcile.quantities(model.simulate({},step('alpha',.05)))
        self.assertIsNone(technique['residual']);self.assertNotAlmostEqual(technique['rows'][-1]['parts'][-1],0,places=4)

    def test_the_view_carries_the_readings_and_their_residuals(self):
        result=laboratory.analyse(regime('reference'),archetypes.experiment('markup'),scenario_parameters=regime('gold'))
        view=result['reconciliation']
        self.assertEqual(len(view['cost_labels']),3);self.assertEqual(len(view['money_labels']),3);self.assertEqual(len(view['quantity_labels']),6)
        for case in view['cases'].values():
            self.assertEqual(len(case['prices']),121);self.assertEqual(len(case['quantities']),121)
            for key in ('price_costs','price_money','production'):self.assertLess(case['residuals'][key],1e-12)


class ComparisonTests(unittest.TestCase):
    def test_the_same_experiment_runs_under_each_constitution(self):
        out=laboratory.constitutions(None,archetypes.experiment('productivity'))
        self.assertEqual([g['id'] for g in out['regimes']],list(archetypes.CONSTITUTIONS))
        self.assertEqual(len(out['t']),121)
        for g in out['regimes']:
            self.assertIsNone(g['error']);self.assertTrue(g['accounting_pass'])
            self.assertEqual(set(g['series']),set(laboratory.COMPARED));self.assertEqual(len(g['series']['price']),121)
            self.assertEqual(len(g['prices']),121);self.assertEqual(len(g['quantities']),121)
        by={g['id']:g['series'] for g in out['regimes']}
        self.assertGreater(by['reference']['price'][-1],1);self.assertLess(by['fullreserve']['price'][-1],.7)
        self.assertEqual(by['reference']['base_money'][-1],None);self.assertEqual(by['fullreserve']['money_stock'][-1],200)
        # the real economy is much the same; it is the money figures that differ
        self.assertLess(abs(by['specie']['real_gdp'][-1]/by['reference']['real_gdp'][-1]-1),.15)

    def test_a_regime_that_cannot_run_is_reported_with_its_reason(self):
        out=laboratory.constitutions(None,step('inflation_target',-.05),['reference','token'])
        self.assertIsNone(out['regimes'][0]['error']);self.assertIn('inflation_target',out['regimes'][1]['error'])
        self.assertIsNone(out['regimes'][1]['series'])
        for bad in ([],['gold','gold'],['nobody'],list('abcdefghijklm')):
            with self.assertRaises(model.ModelError):laboratory.constitutions(None,[],bad)

    def test_a_regime_is_laid_over_the_given_economy(self):
        out=laboratory.constitutions(dict(productivity_growth=.03),[],['gold'])
        plain=laboratory.constitutions(None,[],['gold'])
        self.assertGreater(out['regimes'][0]['series']['real_gdp'][-1],plain['regimes'][0]['series']['real_gdp'][-1])
        self.assertIn('constitutions',laboratory.catalogue())


class LoopTests(unittest.TestCase):
    def test_the_money_loops_are_present_where_their_coefficients_are(self):
        present=lambda name:{l['key'] for l in dynamics.knockout(model.simulate(regime(name),archetypes.experiment('run'))) if l['present']}
        self.assertEqual(len(dynamics.LOOPS),16)
        self.assertIn('balances',present('reference'));self.assertFalse({'reserves','payments','specie'}&present('reference'))
        self.assertIn('reserves',present('gold'));self.assertIn('payments',present('narrow'))
        self.assertTrue({'reserves','specie'}<=present('specie'))

    def test_a_chain_with_an_odd_number_of_minus_signs_balances(self):
        for key,name,polarity,keys,chain in dynamics.LOOPS:
            minus=sum(1 for _,sign in chain if sign=='−')
            self.assertEqual(polarity,'B' if minus%2 else 'R',key)
            self.assertTrue(all(k in model.DEFAULTS for k in keys),key)

    def test_sensitivity_counts_every_path_on_a_hard_money_regime(self):
        out=dynamics.sensitivity(regime('gold'),archetypes.experiment('run'),runs=40,spread=.2)
        self.assertEqual(out['completed']+out['failed'],40);self.assertIn('reserve_response',out['keys'])


if __name__=='__main__':
    unittest.main()
