from pathlib import Path
p = Path('crm/settlement-reliability')
for name in ['jobs_processadminprocessjob', 'jobs_processpendingadminprocessjobs', 'jobs_enqueueadminprocessjob', 'settlements_recalculatecore']:
    source = (p / 'backups' / (name + '.before-widget-recovery-20261009.dg')).read_text(encoding='utf-8')
    source = source.replace('"yyyy-MM-dd\'T\'HH:mm:ssZ","UTC"', '"yyyy-MM-dd\'T\'HH:mm:ssXXX"')
    target = 'settlements_recalculateCore' if name == 'settlements_recalculatecore' else name
    (p / (target + '.dg')).write_text(source, encoding='utf-8')
