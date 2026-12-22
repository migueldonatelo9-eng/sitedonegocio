<?php
/* Base compartilhada com cadastro e login. Cada cadastro espera o admin liberar.
   Leitor vê o painel; operador também envia documentos; só o admin apaga, ajusta e libera contas. */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const GUARDA = "<?php exit; ?>\n";   // mesmo que alguém acesse o arquivo pela web, nada é mostrado

function pasta(): string {
    $env = getenv('EP_DADOS');
    if ($env) { $alvo = $env; }
    else {
        $i = strpos(__DIR__, '/public_html');
        $fora = $i === false ? null : substr(__DIR__, 0, $i) . '/educaplan-dados';
        $alvo = ($fora && (is_dir($fora) || @mkdir($fora, 0700))) ? $fora : __DIR__ . '/dados_privados';
    }
    foreach ([$alvo, "$alvo/docs", "$alvo/lixeira", "$alvo/sessoes"] as $d)
        if (!is_dir($d) && !@mkdir($d, 0700, true)) falha(500, 'O servidor não conseguiu criar a pasta de dados.');
    if (!file_exists("$alvo/.htaccess")) @file_put_contents("$alvo/.htaccess", "Require all denied\n");
    return $alvo;
}
function falha(int $c, string $m): void { http_response_code($c); echo json_encode(['erro' => $m], JSON_UNESCAPED_UNICODE); exit; }
function ler(string $f) { return is_file($f) ? json_decode(substr((string)file_get_contents($f), strlen(GUARDA))) : null; }
function gravar(string $f, $v): void {
    $tmp = $f . '.' . bin2hex(random_bytes(4));
    if (file_put_contents($tmp, GUARDA . json_encode($v, JSON_UNESCAPED_UNICODE)) === false || !rename($tmp, $f)) falha(500, 'Não consegui salvar no servidor.');
}

/* RGF Anexo 1 do Poder Executivo de Criciúma (IBGE 4204608), declarado ao Tesouro Nacional (Siconfi) */
function buscarFiscal(): ?array {
    $ano = (int)gmdate('Y');
    foreach ([$ano, $ano - 1] as $a) foreach ([3, 2, 1] as $q) {
        $c = curl_init("https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf?an_exercicio=$a&in_periodicidade=Q&nr_periodo=$q&co_tipo_demonstrativo=RGF&no_anexo=RGF-Anexo%2001&co_poder=E&id_ente=4204608");
        curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_CONNECTTIMEOUT => 8]);
        $r = curl_exec($c);
        if ($r === false || curl_getinfo($c, CURLINFO_RESPONSE_CODE) !== 200) return null;   // sem resposta: não insiste
        $rcl = $dtp = null;
        foreach (json_decode($r)->items ?? [] as $i) {
            if ($i->coluna !== 'Valor') continue;
            if (str_contains($i->conta, 'QUIDA AJUSTADA PARA') && str_contains($i->conta, 'PESS')) $rcl = (float)$i->valor;
            if (str_contains($i->conta, 'DESPESA TOTAL COM PESSOAL - DTP')) $dtp = (float)$i->valor;
        }
        if ($rcl > 0 && $dtp > 0) return ['rcl' => $rcl, 'dtp' => $dtp, 'periodo' => "{$q}º quadrimestre de $a"];
    }
    return null;
}

$D = pasta();
$cfg = ler("$D/config.php");
$usuarios = fn(): array => array_values((array)(ler("$D/usuarios.php") ?? []));
$achar = function (string $campo, string $v) use ($usuarios) { foreach ($usuarios() as $u) if ($u->$campo === $v) return $u; return null; };
$temAdmin = fn(): bool => (bool)array_filter($usuarios(), fn($u) => $u->papel === 'admin');
ini_set('session.gc_maxlifetime', '28800');
session_save_path("$D/sessoes");
session_name('ep');
session_set_cookie_params(['httponly' => true, 'samesite' => 'Strict', 'secure' => !empty($_SERVER['HTTPS']), 'path' => '/']);
session_start();
/* papel é relido a cada pedido: remover, rebaixar ou trocar a senha vale na hora */
$eu = isset($_SESSION['uid']) ? $achar('id', $_SESSION['uid']) : null;
if ($eu && (($_SESSION['marca'] ?? '') !== substr($eu->hash, -16) || $eu->papel === 'pendente')) $eu = null;
if (!$eu) $_SESSION = [];
$papel = $eu->papel ?? null;
$opera = in_array($papel, ['admin', 'operador'], true);

$a = $_GET['a'] ?? 'estado';
$versao = (int)(ler("$D/versao.php") ?? 0);
/* No painel aberto, receita e despesa de pessoal são sempre as do Tesouro, mesmo que alguém tenha digitado outro valor no simulador. */
function comOficial($p, $g) {
    if (!isset($p->base, $g->rcl, $g->dtp) || $g->rcl <= 0) return $p;
    $p->base->rcl = $g->rcl;
    $p->base->dtp = $g->dtp;
    $p->base->fonte = "Receita e despesa de pessoal: Tesouro Nacional (Siconfi), RGF do Poder Executivo de Criciúma, {$g->periodo}, 12 meses.";
    $r = $g->dtp / $g->rcl;
    foreach ($p->indicadores ?? [] as $i) {
        if (($i->id ?? '') !== 'fiscal') continue;
        foreach ($i->linhas ?? [] as $n => $l) {
            if (!str_contains((string) ($l[0] ?? ''), '(LRF)')) continue;
            $i->linhas[$n][1] = str_replace('.', ',', (string) round($r * 100, 1)) . '%';
            $i->linhas[$n][3] = $r >= .54 ? 'Acima' : ($r >= .513 ? 'Prudencial' : ($r >= .486 ? 'Alerta' : 'Regular'));
        }
    }
    return $p;
}

if ($a === 'estado') {
    echo json_encode(['pronto' => $temAdmin(), 'papel' => $papel, 'nome' => $eu->nome ?? null, 'id' => $eu->id ?? null,
        'versao' => $papel ? $versao : 0, 'sal' => $opera ? $cfg->sal : null], JSON_UNESCAPED_UNICODE);
    exit;
}
/* dado público: guardado por um dia para não consultar o Tesouro a cada acesso */
if ($a === 'fiscal') {
    $g = ler("$D/fiscal.php");
    if (!$g || $g->quando < time() - (isset($g->rcl) ? 86400 : 600)) {
        $n = function_exists('curl_init') ? buscarFiscal() : null;
        if ($n || !isset($g->rcl)) $g = (object)(($n ?? []) + ['quando' => time()]);
        else $g->quando = time() - 85800;
        gravar("$D/fiscal.php", $g);
    }
    echo json_encode(['fiscal' => isset($g->rcl) ? $g : null], JSON_UNESCAPED_UNICODE);
    exit;
}
if ($a === 'acoes') {
    echo json_encode(['acoes' => ler("$D/acoes.php")], JSON_UNESCAPED_UNICODE);
    exit;
}
if ($a === 'painel') {
    if (!$papel) falha(401, 'Entre com seu e-mail e senha.');
    echo json_encode(['painel' => comOficial(ler("$D/painel.php"), ler("$D/fiscal.php"))], JSON_UNESCAPED_UNICODE);
    exit;
}
if ($a === 'lista') {
    if (!$papel) falha(401, 'Entre com seu e-mail e senha.');
    if (!$opera) falha(403, 'Seu acesso é somente ao painel.');
    $docs = array_values(array_filter(array_map('ler', glob("$D/docs/*.php") ?: [])));
    usort($docs, fn($x, $y) => strcmp($x->data, $y->data));
    echo json_encode(['versao' => $versao, 'docs' => $docs], JSON_UNESCAPED_UNICODE);
    exit;
}
if ($a === 'usuarios') {
    if ($papel !== 'admin') falha(403, 'Só o administrador pode fazer isso.');
    echo json_encode(['usuarios' => array_map(fn($u) => ['id' => $u->id, 'nome' => $u->nome, 'email' => $u->email, 'papel' => $u->papel, 'data' => $u->data], $usuarios())], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST' || ($_SERVER['HTTP_X_EP'] ?? '') !== '1') falha(403, 'Pedido não permitido.');
$corpo = json_decode((string)file_get_contents('php://input'));
if (!is_object($corpo)) falha(413, 'Envio inválido ou grande demais para o servidor.');

$trava = fopen("$D/trava", 'c');
flock($trava, LOCK_EX);
$cfg = ler("$D/config.php");
$versao = (int)(ler("$D/versao.php") ?? 0);
$mudou = function () use ($D, &$versao) { gravar("$D/versao.php", ++$versao); };
$senhaOk = fn($s) => is_string($s) && strlen($s) >= 8 && strlen($s) <= 200;

/* no máximo 8 senhas erradas (ou 5 cadastros) por endereço a cada 15 minutos */
$ip = hash('sha256', $_SERVER['REMOTE_ADDR'] ?? '');
$contar = function (string $chave, bool $somar) use ($D) {
    $t = (array)(ler("$D/tentativas.php") ?? []);
    $m = array_values(array_filter((array)($t[$chave] ?? []), fn($x) => $x > time() - 900));
    if ($somar) { $m[] = time(); $t[$chave] = $m; gravar("$D/tentativas.php", $t); }
    return count($m);
};
$errou = function (string $msg) use ($contar, $ip) { $contar($ip, true); falha(401, $msg); };
$salvarUsuarios = fn(array $l) => gravar("$D/usuarios.php", array_values($l));
$entrar = function ($u) { session_regenerate_id(true); $_SESSION['uid'] = $u->id; $_SESSION['marca'] = substr($u->hash, -16); };
$nova = function (string $papel) use ($corpo, $senhaOk, $usuarios) {
    $nome = trim((string)($corpo->nome ?? ''));
    $email = strtolower(trim((string)($corpo->email ?? '')));
    if (mb_strlen($nome) < 3 || mb_strlen($nome) > 80) falha(400, 'Informe seu nome completo.');
    if (strlen($email) > 120 || !filter_var($email, FILTER_VALIDATE_EMAIL)) falha(400, 'E-mail inválido.');
    if (!$senhaOk($corpo->senha ?? null)) falha(400, 'A senha precisa ter pelo menos 8 caracteres.');
    foreach ($usuarios() as $u) if ($u->email === $email) falha(409, 'Este e-mail já tem cadastro.');
    return (object)['id' => bin2hex(random_bytes(8)), 'nome' => $nome, 'email' => $email, 'papel' => $papel,
        'hash' => password_hash($corpo->senha, PASSWORD_DEFAULT), 'data' => gmdate('c')];
};

if ($a === 'configurar') {
    if ($temAdmin()) falha(409, 'O administrador já foi cadastrado.');
    if ($contar($ip, false) >= 8) falha(429, 'Muitas tentativas. Aguarde 15 minutos.');
    $codigo = is_file(__DIR__ . '/setup-codigo.php') ? (string)(include __DIR__ . '/setup-codigo.php') : '';
    if ($codigo === '' || !hash_equals($codigo, trim((string)($corpo->codigo ?? '')))) $errou('Código de instalação incorreto.');
    $u = $nova('admin');
    if (!$cfg) gravar("$D/config.php", ['sal' => bin2hex(random_bytes(16))]);
    $salvarUsuarios([...$usuarios(), $u]);
    $entrar($u);
    echo json_encode(['ok' => true]); exit;
}
if ($a === 'cadastrar') {
    if ($contar("c$ip", false) >= 5) falha(429, 'Muitos cadastros deste endereço. Aguarde 15 minutos.');
    if (count(array_filter($usuarios(), fn($u) => $u->papel === 'pendente')) >= 100) falha(429, 'Há cadastros demais esperando. Fale com o administrador.');
    $u = $nova('pendente');
    $contar("c$ip", true);
    $salvarUsuarios([...$usuarios(), $u]);
    echo json_encode(['ok' => true]); exit;
}
if ($a === 'entrar') {
    if ($contar($ip, false) >= 8) falha(429, 'Muitas tentativas. Aguarde 15 minutos.');
    $u = $achar('email', strtolower(trim((string)($corpo->email ?? ''))));
    if (!$u || !password_verify((string)($corpo->senha ?? ''), $u->hash)) $errou('E-mail ou senha incorretos.');
    if ($u->papel === 'pendente') falha(403, 'Seu cadastro ainda espera a liberação do administrador.');
    $entrar($u);
    echo json_encode(['ok' => true]); exit;
}
if ($a === 'sair') { $_SESSION = []; session_destroy(); echo json_encode(['ok' => true]); exit; }
if (!$papel) falha(401, 'Entre com seu e-mail e senha.');

if ($a === 'senha') {
    if (!password_verify((string)($corpo->atual ?? ''), $eu->hash)) $errou('A senha atual está incorreta.');
    if (!$senhaOk($corpo->nova ?? null)) falha(400, 'A senha precisa ter pelo menos 8 caracteres.');
    $l = $usuarios();
    foreach ($l as $u) if ($u->id === $eu->id) { $u->hash = password_hash($corpo->nova, PASSWORD_DEFAULT); $_SESSION['marca'] = substr($u->hash, -16); }
    $salvarUsuarios($l);
    echo json_encode(['ok' => true]); exit;
}
if (!$opera) falha(403, 'Seu acesso é somente ao painel.');

if ($a === 'adicionar') {
    $d = $corpo->doc ?? null;
    if (!is_object($d) || !preg_match('/^[a-f0-9]{64}$/', (string)($d->id ?? '')) || !is_array($d->tabelas ?? null)) falha(400, 'Documento inválido.');
    $f = "$D/docs/{$d->id}.php";
    if (is_file($f)) { echo json_encode(['repetido' => true, 'versao' => $versao]); exit; }
    gravar($f, ['id' => $d->id, 'nome' => substr((string)($d->nome ?? 'documento'), 0, 300), 'tabelas' => $d->tabelas, 'texto' => (string)($d->texto ?? ''),
        'notas' => (array)($d->notas ?? []), 'data' => gmdate('c'), 'por' => $eu->nome]);
    $mudou();
    echo json_encode(['ok' => true, 'versao' => $versao]); exit;
}

if ($a === 'salvaracoes') {
    $atual = ler("$D/acoes.php");
    if (($atual->data ?? null) !== ($corpo->base ?? null)) falha(409, 'Outra pessoa salvou o plano. Copie o que mudou, atualize a página e salve de novo.');
    if (!is_array($corpo->itens ?? null) || count($corpo->itens) > 100) falha(400, 'Plano inválido.');
    $itens = [];
    foreach ($corpo->itens as $i) {
        $n = [];
        foreach (['id', 'acao', 'meta', 'prazo', 'resp', 'sit', 'obs'] as $k) $n[$k] = mb_substr(trim((string)($i->$k ?? '')), 0, 300);
        $itens[] = $n;
    }
    /* mesma regra dos documentos: só o administrador apaga */
    $antes = array_map(fn($x) => $x->id, $atual->itens ?? []);
    if ($papel !== 'admin' && array_diff($antes, array_column($itens, 'id'))) falha(403, 'Só o administrador pode remover ações.');
    if ($atual) gravar("$D/lixeira/acoes-" . time() . '.php', $atual);
    $novo = ['itens' => $itens, 'data' => gmdate('Y-m-d\\TH:i:s') . substr((string)microtime(), 1, 4) . 'Z', 'por' => $papel];
    gravar("$D/acoes.php", $novo);
    echo json_encode(['acoes' => $novo], JSON_UNESCAPED_UNICODE); exit;
}

if ($a === 'publicar') {
    $p = $corpo->painel ?? null;
    if (!is_object($p) || !is_array($p->registros ?? null) || !is_array($p->indicadores ?? null)) falha(400, 'Painel inválido.');
    $p->data = gmdate('c');
    gravar("$D/painel.php", $p);
    echo json_encode(['ok' => true]); exit;
}

/* daqui para baixo, só o admin */
if ($papel !== 'admin') falha(403, 'Só o administrador pode fazer isso.');
/* nada é destruído: o que o admin apaga vai para a lixeira no servidor */
$apagar = fn(string $f) => rename($f, "$D/lixeira/" . gmdate('Ymd-His') . '-' . basename($f));
if ($a === 'remover' || $a === 'ajustar') {
    $id = (string)($corpo->id ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $id) || !is_file("$D/docs/$id.php")) falha(404, 'Documento não encontrado.');
    if ($a === 'remover') $apagar("$D/docs/$id.php");
    else {
        $d = ler("$D/docs/$id.php"); $i = (int)($corpo->tabela ?? -1);
        if (!isset($d->tabelas[$i])) falha(404, 'Tabela não encontrada.');
        foreach (['tipo', 'mapa', 'cabecalho'] as $k) if (isset($corpo->$k)) $d->tabelas[$i]->$k = $corpo->$k;
        gravar("$D/docs/$id.php", $d);
    }
} elseif ($a === 'limpar') {
    foreach (glob("$D/docs/*.php") ?: [] as $f) $apagar($f);
    if (is_file("$D/painel.php")) $apagar("$D/painel.php");
} elseif ($a === 'usuario') {
    $id = (string)($corpo->id ?? ''); $l = $usuarios(); $i = null;
    foreach ($l as $k => $u) if ($u->id === $id) $i = $k;
    if ($i === null) falha(404, 'Conta não encontrada.');
    if ($id === $eu->id) falha(400, 'Você não pode alterar a própria conta aqui.');
    if (!empty($corpo->remover)) unset($l[$i]);
    elseif (isset($corpo->papel)) {
        if (!in_array($corpo->papel, ['pendente', 'leitor', 'operador', 'admin'], true)) falha(400, 'Perfil inválido.');
        $l[$i]->papel = $corpo->papel;
    } elseif (isset($corpo->nova)) {
        if (!$senhaOk($corpo->nova)) falha(400, 'A senha precisa ter pelo menos 8 caracteres.');
        $l[$i]->hash = password_hash($corpo->nova, PASSWORD_DEFAULT);
    } else falha(400, 'Nada para alterar.');
    $salvarUsuarios($l);
    echo json_encode(['ok' => true]); exit;
} else falha(404, 'Ação desconhecida.');
$mudou();
echo json_encode(['ok' => true, 'versao' => $versao]);
