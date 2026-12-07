"""Agrupa evidências sem credenciais, sessões ou dados administrativos secretos."""
from pathlib import Path
import json, re, zipfile

base=Path('output/bancada-permissoes-20261207')
summary=json.loads((base/'resumo-final.json').read_text(encoding='utf-8'))
assert summary['completo'] and not summary['falhas'], 'Concluir a rodada antes de empacotar'
manifest=json.loads((base/'credenciais.local.json').read_text(encoding='utf-8'))
passwords=[u['senha'] for e in manifest['empresas'] for u in e['usuarios']]
files=[]
for folder in ['api-depois','ui-depois','fotos-depois','revogacao','navegacao-consulta-depois','navegacao-consulta-mobile-depois','api-antes','fotos-antes','navegacao-consulta']:
    files.extend(sorted((base/folder).glob('*.json')))
for name in ['resumo-final.json','correcao-local.json','relatorio-consulta-local.json','estado-final.json','publicacao-final.json','alertas-supabase.json','acessos-verificacao.json']:
    files.append(base/name)
out=base/'evidencias-sem-senhas.zip'
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
    for f in files:
        text=f.read_text(encoding='utf-8')
        assert not any(s in text for s in passwords), 'Senha encontrada em evidência'
        assert not re.search(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',text), 'Token encontrado em evidência'
        assert not re.search(r'"(?:access_token|refresh_token|service_role_key)"\s*:',text,re.I), 'Campo secreto em evidência'
        z.writestr(str(f.relative_to(base)).replace('\\','/'),text)
    z.writestr('LEIA-ME.txt','Bancada de permissões de 07/12/2026.\nOs diretórios *-depois e revogacao contêm os resultados finais.\nOs pilotos *-antes e navegacao-consulta preservam diagnósticos anteriores: incluem falhas de aplicação e ajustes do próprio teste, explicados no relatório. Não são somados ao resultado final.\nOs números contabilizam asserções, não processos comerciais independentes.\nSenhas e sessões não fazem parte deste arquivo.\n')
print(json.dumps({'arquivo':str(out),'evidencias_json':len(files),'bytes':out.stat().st_size}))
