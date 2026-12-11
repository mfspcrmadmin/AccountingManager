from pathlib import Path
import re
root = Path('crm/settlement-reliability')
names = ['recalculatesuppliersettlementsforbooking', 'jobs_processadminprocessjob', 'jobs_processpendingadminprocessjobs', 'jobs_enqueueadminprocessjob', 'settlements_recalculateCore']
for name in names:
    p = root / (name + '.dg')
    s = p.read_text(encoding='utf-8-sig')
    (root / 'backups' / (name.lower() + '.before-explicit-offset-20261014.dg')).write_text(s, encoding='utf-8')
    # The runtime converted the wall clock to UTC but retained the application's offset with XXX.
    s = s.replace('"yyyy-MM-dd\'T\'HH:mm:ssXXX","UTC"', '"yyyy-MM-dd\'T\'HH:mm:ss\'+00:00\'","UTC"')
    variables = list(dict.fromkeys(re.findall(r'(\w+)\.toTime\("yyyy-MM-dd\'T\'HH:mm:ssXXX"\)', s)))
    for v in variables:
        s = s.replace(v + '.toTime("yyyy-MM-dd\'T\'HH:mm:ssXXX")', v + 'Instant')
        pattern = r'^(\s*)' + v + r' = [^\n]+;'
        m = re.search(pattern, s, flags=re.M)
        if not m:
            raise ValueError((name, v))
        indent = m[1].split('\n')[-1]
        lines = [
            '// Parse the wall clock in UTC and apply the ISO offset explicitly; do not use XXX parsing.',
            v + 'Instant = zoho.currenttime;',
            'if(' + v + ' != "")', '{',
            '\tif(!' + v + '.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(Z|[+-][0-9]{2}:[0-9]{2})"))',
            '\t{', '\t\tthrow "Invalid CRM timestamp: " + ' + v + ';', '\t}',
            '\t' + v + 'Instant = ' + v + '.subString(0,19).toTime("yyyy-MM-dd\'T\'HH:mm:ss","UTC");',
            '\tif(' + v + '.length() == 25)', '\t{',
            '\t\t' + v + 'Offset = ' + v + '.subString(20,22).toLong() * 60 + ' + v + '.subString(23,25).toLong();',
            '\t\tif(' + v + '.subString(19,20) == "+")', '\t\t{',
            '\t\t\t' + v + 'Offset = 0 - ' + v + 'Offset;', '\t\t}',
            '\t\t' + v + 'Instant = ' + v + 'Instant.addMinutes(' + v + 'Offset);', '\t}', '}',
        ]
        s = s[:m.end()] + '\n' + '\n'.join(indent + line for line in lines) + s[m.end():]
    p.write_text(s, encoding='utf-8')
