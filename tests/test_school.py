import importlib.util
import json
import math
from pathlib import Path
import sys
import threading
import unittest
import urllib.error
import urllib.request

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import archetypes
import dynamics
import laboratory
import model
import reconcile

PULSE=[dict(parameter='government_share',amount=.02,start=2,end=5,shape='pulse')]
RICH=dict(land_rent_share=.08,land_tax=.3,public_land_fraction=.2,worker_land_fraction=.3,public_equity_fraction=.2,worker_equity_fraction=.2,
          household_debt=40,household_credit_growth=.04,net_export_share=-.03,pension_share=.04,wealth_tax=.01,reserve_backing=.5)
SCHOOL=dict(increasing_risk=.1,profit_investment_response=.5,wage_pressure=.2,interest_markup_response=.5,fiscal_gap_response=1,liquidity_weight=.5)


def closes(test,run):
    test.assertTrue(run['diagnostics']['accounting_pass'])
    for f in run['rows'][::12]:
        m=model.transaction_matrix(f)
        test.assertLess(max(abs(x) for x in m['column_sums']),1e-9);test.assertLess(m['max_row_error'],1e-9)


class MechanismTests(unittest.TestCase):
    def test_coefficients_at_zero_and_inert_knobs_change_nothing(self):
        a=model.simulate({},PULSE)['rows'];b=model.simulate(dict(portfolio_return_response=30),PULSE)['rows']
        for x,y in zip(a,b):
            for k in x:
                if k!='portfolio_value':self.assertEqual(x[k],y[k],k)
        self.assertTrue(all(f['risk_spread']==0 and f['fiscal_lean']==0 and f['target_profit_share']==.35 for f in a))

    def test_every_account_closes_with_the_whole_school_switched_on(self):
        closes(self,model.simulate(dict(RICH,**SCHOOL,equity_wealth_mpc=.01,q_investment_response=.3),PULSE))
        run=model.simulate(SCHOOL,PULSE);closes(self,run)
        self.assertTrue(any('Kalecki, Sraffa, Goodwin and Lerner' in w for w in run['warnings']))
        self.assertFalse(any('Kalecki, Sraffa' in w for w in model.simulate({},PULSE)['warnings']))

    def test_lenders_charge_more_as_gearing_rises_and_investment_gives_way(self):
        # Falling prices shrink the value of capital against a debt fixed in money: Fisher's debt deflation.
        thin=dict(corporate_tax=.4,payout=.9);falling=[dict(parameter='inflation_target',amount=-.04,start=1,end=5,shape='step')]
        plain=model.simulate(thin,falling)['rows'];priced=model.simulate(dict(thin,increasing_risk=.3),falling)['rows']
        self.assertGreater(plain[-1]['gearing'],plain[0]['gearing'])
        self.assertEqual(priced[0]['risk_spread'],0);self.assertGreater(priced[-1]['risk_spread'],0)
        self.assertTrue(all(f['risk_spread']==0 for f in plain))
        f=priced[-1];self.assertAlmostEqual(f['risk_spread'],.3*(f['gearing']-120/240),places=12)
        self.assertAlmostEqual(f['loan_rate'],f['policy_rate']+.01+f['risk_spread'],places=12)
        self.assertLess(priced[100]['investment']/priced[100]['price'],plain[100]['investment']/plain[100]['price'])

    def test_investment_follows_the_rate_of_profit_when_asked(self):
        off=model.simulate({},[])['rows'];on=model.simulate(dict(profit_investment_response=1),[])['rows']
        # Both paths are identical until the rate of profit first leaves its opening value; then investment follows it.
        self.assertEqual(off[1]['investment'],on[1]['investment'])
        self.assertNotEqual(off[1]['profit_rate'],off[0]['profit_rate'])
        self.assertEqual(on[2]['investment']<off[2]['investment'],off[1]['profit_rate']<off[0]['profit_rate'])
        f=off[40];self.assertAlmostEqual(f['profit_rate'],(f['gross_surplus']-f['depreciation'])/(f['price']*(f['private_capital']+f['knowledge_capital'])),places=12)
        lift=[dict(parameter='profit_share',amount=.03,start=2,end=5,shape='step')]
        gain=lambda cfg:model.simulate(cfg,lift)['rows'][40]['investment']/model.simulate(cfg,[])['rows'][40]['investment']
        self.assertGreater(gain(dict(profit_investment_response=1)),gain({}))

    def test_tight_capacity_presses_the_surplus_share_down_and_slack_lifts_it(self):
        run=model.simulate(dict(wage_pressure=.3),PULSE)['rows']
        for f in run:
            gap=f['utilisation']/.95-1
            self.assertAlmostEqual(f['target_profit_share'],.35-.3*gap,places=12)
        self.assertLess(run[30]['target_profit_share'],.35);self.assertGreater(run[-1]['target_profit_share'],.35)
        self.assertGreater(run[-1]['profit_share'],.35)
        with self.assertRaises(model.ModelError):model.simulate(dict(wage_pressure=1,profit_share=.14,land_rent_share=0,government_share=.3),PULSE)

    def test_dear_money_lifts_the_markup(self):
        hike=[dict(parameter='policy_base',amount=.03,start=2,end=5,shape='step')]
        off=model.simulate({},hike)['rows'];on=model.simulate(dict(interest_markup_response=1),hike)['rows']
        self.assertEqual(off[40]['profit_share'],.35);self.assertGreater(on[40]['profit_share'],.35)
        self.assertLess(on[40]['wage_share'],off[40]['wage_share'])
        self.assertAlmostEqual(on[40]['target_profit_share'],.35+on[40]['rate_gap'],places=12)

    def test_the_budget_leans_against_capacity_use_and_is_counted_once(self):
        run=model.simulate(dict(fiscal_gap_response=1.5),PULSE);closes(self,run)
        for f in run['rows']:
            gap=f['utilisation']/.95-1
            self.assertLessEqual(f['fiscal_lean']*gap,1e-12)
            self.assertAlmostEqual(f['public_investment'],.15*f['government'],places=10)
        plain=model.simulate({},PULSE)['rows']
        spread=lambda rows:max(f['utilisation'] for f in rows)-min(f['utilisation'] for f in rows)
        self.assertLess(spread(run['rows']),spread(plain))

    def test_a_leaning_budget_or_a_parked_rate_ends_the_boom_spiral(self):
        hot=dict(profit_share=.2778)
        with self.assertRaises(model.ModelError):model.simulate(hot,[])
        for cure in (dict(fiscal_gap_response=1),dict(policy_inflation_response=0,policy_gap_response=0)):
            rows=model.simulate(dict(hot,**cure),[])['rows']
            self.assertLess(max(f['utilisation'] for f in rows),1.1);self.assertLess(max(f['inflation'] for f in rows),.06)

    def test_money_moves_the_quote_only_when_given_weight(self):
        off=model.simulate({},PULSE)['rows'];on=model.simulate(dict(liquidity_weight=1,market_delay=.125),PULSE)['rows']
        self.assertEqual(off[0]['market_value'],on[0]['market_value'])
        self.assertAlmostEqual(off[0]['portfolio_value'],off[0]['market_value'],places=9)
        self.assertAlmostEqual(off[0]['equity_money_ratio'],off[0]['market_value']/off[0]['deposits'],places=12)
        for x,y in zip(off,on):
            for k in ('real_gdp','earnings','deposits','policy_rate'):self.assertEqual(x[k],y[k],k)
        self.assertNotEqual(off[60]['market_value'],on[60]['market_value'])
        self.assertLess(abs(on[60]['market_value']/on[60]['portfolio_value']-1),.05)

    def test_credit_flow_is_the_change_in_private_debt(self):
        run=model.simulate(dict(household_debt=40,household_credit_growth=.05),PULSE);rows=run['rows']
        for a,b in zip(rows,rows[1:]):
            change=(b['firm_net_debt']+b['household_debt']-a['firm_net_debt']-a['household_debt'])/(b['t']-a['t'])
            self.assertAlmostEqual(change,a['credit_flow_gdp']*a['nominal_gdp'],places=8)
            self.assertAlmostEqual(a['private_debt_gdp'],(a['firm_net_debt']+a['household_debt'])/a['nominal_gdp'],places=12)


class ReadingTests(unittest.TestCase):
    def setUp(self):
        self.run=model.simulate(dict(RICH,**SCHOOL),PULSE)

    def test_class_profits_frontier_q_markup_and_balances_are_identities(self):
        for f,d,m,b,n in zip(self.run['rows'],reconcile.distribution(self.run),reconcile.monopoly(self.run,2.5),reconcile.balances(self.run),reconcile.norms(self.run)['rows']):
            self.assertLess(abs(reconcile.class_profits(f)['residual']),1e-9)
            self.assertLess(abs(d['frontier_residual']),1e-12);self.assertLess(abs(d['q_residual']),1e-12)
            self.assertAlmostEqual(d['profit_rate'],d['maximum']*(1-d['wage_share']),places=12)
            self.assertAlmostEqual(d['return_on_capital'],d['q']*d['yield_on_value'],places=12)
            self.assertLess(abs(m['residual']),1e-12);self.assertLess(abs(b['residual']),1e-12);self.assertLess(abs(n['residual']),1e-9)
            self.assertAlmostEqual(b['private'],b['households']+b['business'],places=12)

    def test_the_wage_share_at_q_one_earns_exactly_the_required_return(self):
        f,d=self.run['rows'][40],reconcile.distribution(self.run)[40]
        capital=f['price']*(f['private_capital']+f['knowledge_capital']);net=f['nominal_gdp']-f['depreciation']
        left=net*(1-d['wage_share_allowed'])-f['tax_f']-f['rent']
        self.assertAlmostEqual(left/capital,d['required'],places=12)
        self.assertEqual(d['wage_share_allowed']>d['wage_share'],left<net-f['wages']-f['tax_f']-f['rent'])

    def test_rates_of_return_tie_capital_to_shares_through_q(self):
        t=reconcile.tape(None,dict(equity_gdp=2.5,profit_gdp=.09,equity_q=2.,nominal_10y=.05,real_10y=.03))
        r=reconcile.rates_of_return(self.run,t);f=self.run['rows'][40];x=r['rows'][40]
        capital=f['price']*(f['private_capital']+f['knowledge_capital'])
        self.assertAlmostEqual(x['capital'],(f['earnings']+f['firm_interest'])/capital,places=12)
        self.assertAlmostEqual(x['quoted_yield']*f['market_value'],x['net_worth']*(capital-f['firm_net_debt']),places=9)
        self.assertIsNone(r['rows'][0]['growth']);self.assertIsNotNone(r['rows'][8]['growth'])
        self.assertAlmostEqual(r['observed']['quoted_yield'],.036);self.assertAlmostEqual(r['observed']['net_worth'],.072)
        self.assertIsNone(reconcile.rates_of_return(self.run,reconcile.tape(None))['observed']['net_worth'])

    def test_the_markup_for_a_profit_share_delivers_that_share(self):
        f=model.simulate({},[])['rows'][0];need=reconcile.markup_for_profits(f,2,.2)
        added=f['nominal_gdp']-f['rent'];wages=need['wage_share']*added;surplus=added-wages
        tax_rate=f['tax_f']/(f['gross_surplus']-f['depreciation']-f['firm_interest'])
        self.assertAlmostEqual((surplus-f['depreciation']-f['firm_interest'])*(1-tax_rate)/f['nominal_gdp'],.2,places=12)
        self.assertAlmostEqual(need['markup'],2*added/(wages+added),places=12)
        self.assertGreater(need['markup'],reconcile.monopoly(dict(rows=[f]),2)[0]['markup'])
        self.assertIsNone(reconcile.markup_for_profits(f,2,None));self.assertIsNone(reconcile.markup_for_profits(f,2,.95))

    def test_financing_positions_follow_their_definitions(self):
        for f,x in zip(self.run['rows'],reconcile.financing(self.run)):
            cash=f['gross_surplus']-f['tax_f']
            expected='Ponzi' if cash<f['firm_interest'] else 'speculative' if f['firm_saving']<f['investment'] else 'hedge'
            self.assertEqual(x['position'],expected);self.assertAlmostEqual(x['borrowing']*f['nominal_gdp'],f['investment']-f['firm_saving'],places=9)
        row=lambda **k:dict(dict(t=0,gross_surplus=30,tax_f=2,firm_interest=10,firm_saving=12,investment=20,gearing=.5,risk_spread=0,nominal_gdp=100),**k)
        self.assertEqual([x['position'] for x in reconcile.financing(dict(rows=[row(),row(firm_saving=21),row(firm_interest=29)]))],['speculative','hedge','Ponzi'])
        self.assertIsNone(reconcile.financing(dict(rows=[row(firm_interest=-1)]))[0]['interest_cover'])

    def test_norms_are_the_stock_flow_ratio_of_the_spending_rule(self):
        n=reconcile.norms(model.simulate(dict(wealth_mpc=.02,worker_mpc=.9,owner_mpc=.5),[]))
        self.assertAlmostEqual(n['worker_norm'],5);self.assertAlmostEqual(n['owner_norm'],25)
        self.assertIsNone(reconcile.norms(model.simulate(dict(wealth_mpc=0),[]))['worker_norm'])

    def test_demand_is_wage_led_at_the_default_and_the_test_says_when_it_cannot_run(self):
        d=reconcile.demand_regime(model.simulate({},PULSE))
        self.assertEqual(d['demand'],'wage-led');self.assertLess(d['at'][0]['utilisation'],0);self.assertEqual(d['at'][-1]['t'],15)
        other=model.simulate(dict(profit_share=.36),PULSE)['rows'];base=model.simulate({},PULSE)['rows']
        self.assertAlmostEqual(d['at'][0]['utilisation'],other[40]['utilisation']-base[40]['utilisation'],places=12)
        self.assertIn('top of its range',reconcile.demand_regime(model.simulate(dict(profit_share=.65,land_rent_share=0),[]))['reason'])

    def test_the_analysed_result_carries_the_readings_and_closed_residuals(self):
        r=laboratory.analyse(dict(RICH),PULSE,None,dict(RICH,**SCHOOL))
        for case in ('baseline','scenario'):
            c=r['reconciliation']['cases'][case]
            for k in ('class_profits','frontier','q_identity','degree_of_monopoly','three_balances','private_assets'):self.assertLess(c['residuals'][k],1e-9,k)
            self.assertEqual(len(c['distribution']),len(c['credit']));self.assertEqual(len(c['financing']),len(c['balances']))
        self.assertEqual(len(r['reconciliation']['class_labels']),5)
        json.dumps(r['reconciliation'],allow_nan=False);json.dumps(r['dynamics'],allow_nan=False)


class DynamicsTests(unittest.TestCase):
    def test_only_loops_on_the_path_are_knocked_out_and_the_effect_is_the_difference(self):
        run=model.simulate({},PULSE);loops={l['key']:l for l in dynamics.knockout(run)}
        self.assertEqual({k for k,l in loops.items() if l['present']},{'policy','rates','accelerator','extrapolation','balances'})
        self.assertTrue(all(l['effects'] is None and l['reason'] is None for l in loops.values() if not l['present']))
        without=model.simulate(dict(accelerator=0),PULSE)['rows'];e=loops['accelerator']['effects'][0]
        self.assertEqual(e['t'],5);self.assertAlmostEqual(e['real_gdp'],run['rows'][40]['real_gdp']/without[40]['real_gdp']-1,places=12)
        self.assertAlmostEqual(e['utilisation'],run['rows'][40]['utilisation']-without[40]['utilisation'],places=12)

    def test_a_shocked_loop_counts_as_present_and_its_shock_is_removed(self):
        run=model.simulate({},[dict(parameter='fiscal_gap_response',amount=1,start=2,end=5,shape='step')])
        loop=next(l for l in dynamics.knockout(run) if l['key']=='budget')
        self.assertTrue(loop['present']);plain=model.simulate({},[])['rows']
        self.assertAlmostEqual(loop['effects'][-1]['real_gdp'],run['rows'][-1]['real_gdp']/plain[-1]['real_gdp']-1,places=12)

    def test_a_loop_whose_removal_breaks_the_path_says_so(self):
        run=model.simulate(dict(profit_share=.2778,fiscal_gap_response=1),[])
        loop=next(l for l in dynamics.knockout(run) if l['key']=='budget')
        self.assertIsNone(loop['effects']);self.assertIn('Without this loop the path fails',loop['reason'])

    def test_every_chain_has_the_polarity_its_signs_imply_and_real_switches(self):
        for key,name,polarity,keys,chain in dynamics.LOOPS:
            self.assertTrue(all(k in model.DEFAULTS for k in keys),key)
            self.assertIsNone(chain[-1][1]);self.assertTrue(all(sign in ('+','−') for _,sign in chain[:-1]))
            closed=chain[0][0]==chain[-1][0]
            if closed:self.assertEqual('B' if sum(sign=='−' for _,sign in chain[:-1])%2 else 'R',polarity,key)

    def test_sensitivity_is_repeatable_ordered_and_counts_its_failures(self):
        a=dynamics.sensitivity({},PULSE,40,.2,1);b=dynamics.sensitivity({},PULSE,40,.2,1)
        self.assertEqual(a,b);self.assertEqual(a['completed']+a['failed'],40);self.assertEqual(len(a['t']),121)
        self.assertNotIn('equity_wealth_mpc',a['keys']);self.assertIn('worker_mpc',a['keys'])
        central=model.simulate({},PULSE)['rows'];self.assertEqual(a['central']['real_gdp'],[f['real_gdp'] for f in central])
        for k in dynamics.BANDS:
            for i in (0,40,120):
                v=[a['bands'][k][str(level)][i] for level in dynamics.LEVELS]
                if None not in v:self.assertEqual(v,sorted(v),(k,i))
        self.assertEqual(a['bands']['real_gdp']['0.5'][0]<a['bands']['real_gdp']['0.95'][0] or a['bands']['real_gdp']['0.5'][0]==a['bands']['real_gdp']['0.95'][0],True)
        tight=dynamics.sensitivity({},PULSE,40,.01,1)
        width=lambda s:s['bands']['real_gdp']['0.95'][80]-s['bands']['real_gdp']['0.05'][80]
        self.assertLess(width(tight),width(a))

    def test_sensitivity_draws_stay_inside_each_assumptions_range(self):
        s=dynamics.sensitivity(dict(worker_mpc=.97),[],20,.5,3)
        self.assertEqual(s['completed']+s['failed'],20)
        for bad in (dict(runs=5),dict(runs=1000),dict(runs=True),dict(spread=0),dict(spread=.9)):
            with self.assertRaises(ValueError):dynamics.sensitivity({},[],**dict(dict(runs=20,spread=.2),**bad))


class ArchetypeAndRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec=importlib.util.spec_from_file_location('launcher',ROOT/'hard_money_forrester_with_knobs.py')
        cls.app=importlib.util.module_from_spec(spec);spec.loader.exec_module(cls.app)
        cls.server=cls.app.ThreadingHTTPServer(('127.0.0.1',0),cls.app.Handler)
        cls.thread=threading.Thread(target=cls.server.serve_forever,daemon=True);cls.thread.start()
        cls.url='http://127.0.0.1:'+str(cls.server.server_port)

    @classmethod
    def tearDownClass(cls):cls.server.shutdown();cls.server.server_close();cls.thread.join()

    def post(self,path,data):
        req=urllib.request.Request(self.url+path,data=json.dumps(data).encode(),headers={'Content-Type':'application/json'})
        return urllib.request.urlopen(req,timeout=20)

    def test_the_school_archetypes_use_only_their_stated_levers_and_carry_sources(self):
        school={a['id']:a for a in archetypes.ARCHETYPES if a['id'] in ('kalecki','sraffa','godley','minsky','keen')}
        self.assertEqual(len(school),5)
        for a in school.values():
            self.assertTrue(all(k in model.DEFAULTS for k in a['values']));self.assertTrue(a['limit'] and a['question'])
            self.assertTrue(all(s.startswith('https://doi.org/') or s.startswith('https://www.levyinstitute.org/publications/') for s in a['sources']),a['id'])
        self.assertGreater(school['kalecki']['values']['fiscal_gap_response'],0);self.assertEqual(school['kalecki']['values']['policy_inflation_response'],0)
        self.assertEqual(set(school['sraffa']['values']),{'interest_markup_response'})

    def test_sensitivity_route_and_dynamics_in_the_bootstrap(self):
        with self.post('/api/sensitivity',{'parameters':{'years':3},'shocks':[],'runs':20,'spread':.1}) as response:
            s=json.load(response);self.assertEqual(s['runs'],20);self.assertEqual(len(s['t']),25)
        with self.assertRaises(urllib.error.HTTPError) as cm:self.post('/api/sensitivity',{'parameters':{},'runs':3})
        self.assertEqual(cm.exception.code,400)
        with urllib.request.urlopen(self.url+'/api/bootstrap',timeout=20) as response:
            boot=json.load(response);self.assertEqual(len(boot['result']['dynamics']['loops']),len(dynamics.LOOPS))
            self.assertIn('demand',boot['result']['reconciliation']['cases']['scenario'])


if __name__=='__main__':unittest.main()
