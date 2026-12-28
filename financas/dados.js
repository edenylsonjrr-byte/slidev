// Onde os dados moram. No Claude: banco do artefato, sincronizado entre iPhone e PC.
// Fora dele (site instalado na tela de início): só neste aparelho.
const COL = 'itens'
const CHAVE = 'financas'
export const noClaude = !!window.claude?.use

let db = null
let docs = new Map()
let demo = null
let pronto = false
let avisar = () => {}

export function lista() {
  return [
    ...(demo || docs).values(),
  ]
}
export const pega = id => (demo || docs).get(id)
export const estaPronto = () => pronto || !!demo
export const emDemo = () => !!demo
const perfil = () => Object.fromEntries(Object.entries(docs.get('config') || {}).filter(([k, v]) => ['nome', 'foto'].includes(k) && v))
/** Troca os dados da tela por exemplos em memória; null volta aos reais. */
export function demonstrar(itens) {
  demo = itens && new Map(itens.map(d => [d.id, d]))
  if (demo) {
    demo.set('config', {
      ...demo.get('config'),
      ...perfil(),
    })
  }
  avisar({})
}
export const novoId = () => crypto.randomUUID()

export async function iniciar(aoMudar) {
  avisar = aoMudar
  if (!noClaude) {
    const ler = () => {
      try {
        docs = new Map(JSON.parse(localStorage.getItem(CHAVE) || '[]').map(d => [d.id, d]))
        pronto = true
        avisar({})
      }
      catch { avisar({ erro: 'Este navegador não deixou ler os dados salvos.' }) }
    }
    ler()
    addEventListener('storage', e => e.key === CHAVE && ler())
    navigator.storage?.persist?.()
    return
  }
  const demora = setTimeout(() => !pronto && avisar({ erro: 'Está demorando para abrir seus dados. Confira a internet; a tela atualiza sozinha.' }), 12000)
  db = await window.claude.use('db')
  if (!db) {
    clearTimeout(demora)
    avisar({ erro: 'Não consegui abrir seus dados. Entre na sua conta do Claude e abra o painel de novo.' })
    return
  }
  db.collection(COL).onSnapshot((snap) => {
    docs = new Map(snap.docs.map(d => [
      d.id,
      {
        ...d.data(),
        id: d.id,
      },
    ]))
    // Cópia em cache serve para mostrar, nunca para gravar por cima.
    if (!snap.metadata.fromCache) {
      pronto = true
      clearTimeout(demora)
    }
    avisar({})
  }, () => {
    pronto = false
    clearTimeout(demora)
    avisar({ erro: 'A conexão com seus dados caiu. Feche e abra o painel de novo.' })
  })
}

const GRUPO = 5
const espera = ms => new Promise(ok => setTimeout(ok, ms))
/** O banco limita o ritmo de gravação: quando ele pede calma, espera e tenta de novo. */
async function insistir(f, vez = 0) {
  try {
    return await f()
  }
  catch (e) {
    if (vez >= ({ resource_exhausted: 5, unavailable: 1 }[e?.code] || 0))
      throw e
    await espera(1000 * 2 ** vez)
    return insistir(f, vez + 1)
  }
}
async function emGrupos(lista, f) {
  for (let i = 0; i < lista.length; i += GRUPO)
    await Promise.all(lista.slice(i, i + GRUPO).map(x => insistir(() => f(x))))
}

/** Grava tudo e só depois apaga: se falhar no meio, nada antigo se perde. Devolve a função que desfaz. */
export async function gravar(novos, apagar = []) {
  if (!estaPronto())
    throw new Error('Seus dados ainda não abriram. Espere um instante e tente de novo.')
  const limpos = novos.map(d => JSON.parse(JSON.stringify(d)))
  const ids = [
    ...limpos.map(d => d.id),
    ...apagar,
  ]
  const antes = ids.map(id => [
    id,
    pega(id),
  ])
  if (demo) {
    demo = new Map(demo)
    limpos.forEach(d => demo.set(d.id, d))
    apagar.forEach(id => demo.delete(id))
    avisar({})
    return desfazer(antes)
  }
  await persistir(limpos, apagar)
  return desfazer(antes)
}
/** Nome e foto são da pessoa: ficam salvos de verdade mesmo durante a demonstração. */
export async function gravarPerfil(novo) {
  if (!pronto)
    throw new Error('Seus dados ainda não abriram. Espere um instante e tente de novo.')
  await persistir([
    {
      ...docs.get('config'),
      ...novo,
      k: 'config',
      id: 'config',
    },
  ], [])
  if (demo) {
    demo = new Map(demo).set('config', {
      ...demo.get('config'),
      ...novo,
    })
    avisar({})
  }
}
async function persistir(limpos, apagar) {
  try {
    if (db) {
      await emGrupos(limpos, d => db.doc(`${COL}/${d.id}`).set(d))
      await emGrupos(apagar, id => db.doc(`${COL}/${id}`).delete())
    }
    else {
      const copia = new Map(docs)
      limpos.forEach(d => copia.set(d.id, d))
      apagar.forEach(id => copia.delete(id))
      localStorage.setItem(CHAVE, JSON.stringify([
        ...copia.values(),
      ]))
      docs = copia
      avisar({})
    }
  }
  catch (e) {
    throw new Error(e?.code === 'quota_exceeded'
      ? 'O espaço de dados acabou.'
      : limpos.length + apagar.length > 1
        ? 'Só uma parte foi salva. Confira a internet e repita para completar.'
        : 'Não consegui salvar. Confira a internet e tente de novo.')
  }
}
/** O desfazer da demonstração não pode cair nos dados reais, nem o contrário. */
function desfazer(antes) {
  const era = emDemo()
  return async () => {
    if (emDemo() !== era)
      throw new Error('Você trocou de dados. Não há o que desfazer aqui.')
    return gravar(antes.filter(a => a[1]).map(a => a[1]), antes.filter(a => !a[1]).map(a => a[0]))
  }
}

export function copia() {
  return JSON.stringify({
    app: 'financas',
    itens: lista(),
  }, null, 1)
}
