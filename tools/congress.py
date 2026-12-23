"""python3 tools/congress.py PATH_TO_Congress_Israel_Bills > report.json
Source revision 909ad47bd440b5914e43b3642e87280d7dfca6d1. Requires only Python 3.
LegiScan CC BY 4.0. Extract, classify, correct chamber and verify against Plotly.
"""
import ast
import csv
import json
from collections import Counter
from pathlib import Path
import sys

root = Path(sys.argv[1])
def rows(table):
    with (root / 'csv' / (table + '.csv')).open(encoding='latin1', newline='') as f:
        yield from csv.DictReader(f)

cells = json.loads((root / 'AIPAC.ipynb').read_text())['cells']
weights = dict(ast.literal_eval(ast.parse(''.join(cells[4]['source'])).body[0].value))
terms = ['israel', 'palestine', 'netanyahu', 'palestinian']
bills = {b['bill_id']: b for b in rows('bills')
         if any(t in (b['title']+' '+b['description']).lower() for t in terms)}
assert len(bills) == len(weights) == 160
assert set(weights) == {b['bill_number'] for b in bills.values()}
labels = {
 'HB340':'Sanctions on foreign financing of Hamas',
 'HR311':'Expanding the Abraham Accords',
 'HCR57':'Support for Israel',
 'HR771':'Support for Israel after October 7',
 'HR793':'Release of hostages held by Hamas',
 'SR417':'Standing with Israel against terrorism',
 'HB6126':'Israel security funding · November',
 'HR845':'Censure of Rep. Rashida Tlaib',
 'HR883':'Condemning the “river to the sea” slogan',
 'HR888':'Israel’s right to exist',
 'HB6679':'Immigration restrictions for participants in attacks',
 'SR504':'Request for a human rights report',
 'HR966':'Condemning sexual violence by Hamas',
 'HB7217':'Israel security funding · February',
 'HR1143':'Condemning Iran’s attack on Israel',
 'HB8034':'Israel security funding · April',
 'HB8369':'Delivery of defense equipment to Israel',
}
rules = {'HR838','HR980','HR1125','HR1137','HR1149','HR1160','HR1227'}
prefix = {'HB':'H.R.', 'HR':'H.Res.', 'HCR':'H.Con.Res.', 'SR':'S.Res.'}
rolls = {}
for r in sorted(rows('rollcalls'), key=lambda row: row['date']):
    b = bills.get(r['bill_id'])
    if not b:
        continue
    n = b['bill_number']
    chamber = r['chamber']
    question, number = r['description'].split(' RC# ')
    year = int(r['date'][:4])
    kind = 'Measure'
    if n in rules:
        kind = 'Rule'
    elif any(x in question for x in ('Table', 'Recommit', 'Previous Question')):
        kind = 'Motion'
    if chamber == 'House':
        url = f'https://clerk.house.gov/Votes/{year}{number}'
    else:
        session = year - 2022
        url = f'https://www.senate.gov/legislative/LIS/roll_call_votes/vote118{session}/vote_118_{session}_{int(number):05}.htm'
    if chamber == 'Senate' and n == 'HB6126':
        question = 'Motion to table the motion to proceed to H.R. 6126'
    code = n.rstrip('0123456789')
    bill = prefix[code]+' '+n[len(code):]
    title = 'Floor debate rules · '+bill if n in rules else labels[n]
    rolls[r['roll_call_id']] = dict(date=r['date'], chamber=chamber, bill=bill, title=title,
        detail=b['description'], kind=kind, question=question, number=number, url=url,
        link=b['state_link'], weight=weights[n], counts=[int(r[k]) for k in ['yea','nay','absent','nv']])
assert len(rolls) == 33 and len({r['bill'] for r in rolls.values()}) == 24
people = {p['people_id']: p for p in rows('people')}
records = {}
for v in rows('votes'):
    key = v['roll_call_id']
    if key in rolls:
        record = records.setdefault(v['people_id'], {})
        assert key not in record
        record[key] = dict(Yea='Y', Nay='N', Absent='A', NV='P')[v['vote_desc']]
for key, r in rolls.items():
    c = Counter(row.get(key) for row in records.values())
    assert [c[k] for k in 'YNAP'] == r['counts'], (r, c)
plot = (root/'congress_voting_analysis.html').read_text().rsplit('Plotly.newPlot(',1)[1].split(',',1)[1]
traces, _ = json.JSONDecoder().raw_decode(plot.lstrip())
original = {str(i):score for t in traces for i,score in zip(t['y'],t['x'])}
members = []
for i, record in records.items():
    p = people[i]
    chamber, = {rolls[k]['chamber'] for k in record}
    district = p['district'][3:]
    if chamber == 'Senate':
        district = district.split('-')[0]
    points = sum({5:(10,2),4:(8,4),1:(2,10)}[rolls[k]['weight']][v=='N']
                 for k,v in record.items() if v in 'YN') / 10
    if p['party'] != 'I':
        assert abs(original.pop(i)-points)<.001, (i,points)
    members.append(dict(name=p['name'], party=p['party'], district=district, chamber=chamber,
                        votes=''.join(record.get(k,'-') for k in rolls), points=points))
assert not original and len(members)==539
json.dump(dict(rolls=list(rolls.values()),members=members),sys.stdout,separators=(',',':'))
