/**
 * The connectivity test without python.
 *
 * pod-conn's check needs python, and plenty of containers have none: a JVM
 * image, a slim Ubuntu with a Go binary, an nginx. They nearly always have
 * something that can open a socket — a JDK, perl, bash's /dev/tcp, nc — and
 * often curl, wget, openssl and getent beside it. So the test asks the
 * container what it has (one `command -v` per tool, once) and picks:
 *
 *  1. python — pod-conn, unchanged;
 *  2. java — a JDK runs one source file directly (Java 11+), with every step
 *     native: DNS, TCP, TLS, HTTP, and the protocol exchanges;
 *  3. a shell runner — sockets through perl, else bash's /dev/tcp, else nc;
 *     TLS through openssl s_client; HTTP through curl, else wget; DNS through
 *     getent, else nslookup.
 *
 * None of them decides anything. The host builds every exchange
 * (conn-protocols) and reads every answer: the runners only move bytes and
 * report what the tools printed, raw, in a few line shapes parsed below. The
 * request goes in on stdin, never on a command line, for the reason pod-conn
 * gives; the scripts themselves are fixed text and may sit in argv.
 */
import type { PodTarget } from './pod-files';
import { execArgsWithStdin } from './pod-python';
import { PROTOCOLS, plainSteps, splitReplies, isProtocol, type ProtoStep } from './conn-protocols';
import { parseHostPort, interpretConn, type ConnRequest, type ConnResult } from './pod-conn';

// ── What the container has ─────────────────────────────────────────────────

export const TOOLS = ['python3', 'python', 'java', 'javac', 'perl', 'bash', 'timeout', 'od', 'xxd', 'hexdump',
  'openssl', 'curl', 'wget', 'getent', 'nslookup', 'nc', 'busybox'] as const;

/** One exec, printing `have <tool>` per tool found and `tmp <dir>` for a folder it may write. */
export const DETECT_SCRIPT = String.raw`
for c in ${TOOLS.join(' ')}; do command -v "$c" >/dev/null 2>&1 && echo "have $c"; done
if command -v java >/dev/null 2>&1 && java --list-modules 2>/dev/null | grep -q '^jdk.compiler'; then echo "have jdk.compiler"; fi
if command -v wget >/dev/null 2>&1 && wget --version 2>&1 | grep -q 'GNU Wget'; then echo "have gnu-wget"; fi
for d in /tmp "$HOME" /dev/shm /var/tmp; do if [ -n "$d" ] && [ -d "$d" ] && [ -w "$d" ]; then echo "tmp $d"; break; fi; done
`;

export interface PodTools { have: Set<string>; tmp?: string }

export function parseTools(stdout: string): PodTools {
  const have = new Set<string>();
  let tmp: string | undefined;
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^(have|tmp) (.+)$/.exec(line.trim());
    if (!m) continue;
    if (m[1] === 'have') have.add(m[2]);
    else if (!tmp && /^\/[^\0\n]*$/.test(m[2])) tmp = m[2];
  }
  return { have, tmp };
}

export type RunnerId = 'python' | 'java' | 'shell' | 'none';
export type SockTool = 'perl' | 'bash' | 'nc';

export interface RunnerPlan {
  id: RunnerId;
  sock?: SockTool;
  tls?: 'openssl';
  http?: 'curl' | 'wget';
  gnuWget?: boolean;
  dns?: 'perl' | 'getent' | 'nslookup';
  hex?: 'perl' | 'od' | 'xxd' | 'hexdump';
  timeout?: boolean;
  tmp?: string;
  /** For people: "perl + openssl + curl". */
  label: string;
}

/** Everything a runner was looked for, for the message when there is none. */
export const LOOKED_FOR = 'python3, python, a JDK (java with javac), perl, bash, nc, curl, wget, openssl, getent and nslookup';

/** Which runner, and which tool does what, from what the container has. Python is decided before this. */
export function planRunner(tools: PodTools): RunnerPlan {
  const h = (t: string) => tools.have.has(t);
  if (h('java') && (h('javac') || h('jdk.compiler')) && tools.tmp) return { id: 'java', tmp: tools.tmp, label: 'java' };
  const hex = h('perl') ? 'perl' : h('od') ? 'od' : h('xxd') ? 'xxd' : h('hexdump') ? 'hexdump' : undefined;
  const timeout = h('timeout');
  const sock: SockTool | undefined = h('perl') ? 'perl'
    : h('bash') && timeout && hex ? 'bash'
    : h('nc') && timeout && hex ? 'nc' : undefined;
  const tls = h('openssl') && timeout && hex ? 'openssl' as const : undefined;
  const http = h('curl') && hex ? 'curl' as const : h('wget') && hex ? 'wget' as const : undefined;
  const dns = sock === 'perl' ? 'perl' as const : h('getent') ? 'getent' as const : h('nslookup') && hex ? 'nslookup' as const : undefined;
  if (!hex || (!sock && !tls && !http && !dns)) return { id: 'none', label: 'nothing' };
  const label = [sock, tls, http].filter(Boolean).join(' + ') || (dns ?? 'shell');
  return { id: 'shell', sock, tls, http, gnuWget: h('gnu-wget'), dns, hex, timeout, tmp: tools.tmp, label };
}

/**
 * Why this runner cannot do this test, in a sentence — or undefined when it can.
 * Said before anything runs, so a missing tool is named rather than failing as
 * a refused connection.
 */
export function cannotRun(plan: RunnerPlan, req: ConnRequest): string | undefined {
  if (plan.id === 'none') return `Nothing in this container can open a connection: looked for ${LOOKED_FOR}.`;
  if (plan.id !== 'shell') return undefined;
  if (req.kind === 'http') {
    if (!plan.http) return 'There is no curl or wget in this container, so it cannot make an HTTP request.';
    if (plan.http === 'wget' && !plan.gnuWget && req.method && req.method !== 'GET' && req.method !== 'POST') {
      return `This container's wget (busybox) sends only GET and POST, not ${req.method}.`;
    }
    return undefined;
  }
  if (req.kind === 'dns') return plan.dns ? undefined : 'There is no getent, nslookup or perl in this container to look a name up with.';
  if (req.kind === 'tcp') {
    if (req.tls) return plan.tls ? undefined : 'There is no openssl in this container, so it cannot shake hands over TLS.';
    return plan.sock ? undefined : 'Nothing here can open a plain TCP connection: no perl, bash with timeout, or nc.';
  }
  return plan.sock ? undefined : 'Nothing here can open a connection and talk: no perl, bash with timeout, or nc.';
}

// ── The request, as lines ───────────────────────────────────────────────────

/** Every byte as a three-digit octal escape: what POSIX printf takes, and nothing it could read as a format. */
export function octal(b: Buffer): string {
  let s = '';
  for (const x of b) s += `\\${x.toString(8).padStart(3, '0')}`;
  return s;
}

interface Where { host: string; port?: number }

function whereOf(req: ConnRequest): Where {
  if (req.kind === 'http') {
    const u = new URL(req.url);
    return { host: u.hostname.replace(/^\[|\]$/g, ''), port: u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80 };
  }
  const hp = parseHostPort(req.url, false);
  return 'error' in hp ? { host: req.url } : hp;
}

function common(req: ConnRequest): string[] {
  const w = whereOf(req);
  const out = [`kind ${req.kind}`, `host ${w.host}`, `timeout ${req.timeoutSeconds}`];
  if (w.port) out.push(`port ${w.port}`);
  if (req.tls) out.push('tls 1');
  if (req.insecure) out.push('insecure 1');
  if (req.kind === 'http') {
    out.push(`url ${req.url}`, `method ${req.method ?? 'GET'}`);
    if (req.proxy) out.push(`proxy ${req.proxy}`);
    for (const h of req.headers ?? []) out.push(`header ${h.key}: ${h.value}`);
  }
  return out;
}

/** For the shell runner (and the perl it hands sockets to): every send in one, octal. */
export function shellRequest(req: ConnRequest): string {
  const out = common(req);
  if (req.kind === 'proto' && req.protocol) {
    const all = Buffer.concat(plainSteps(req.protocol).map(s => Buffer.from(s.send ?? '', 'hex')));
    if (all.length) out.push(`send ${octal(all)}`);
  }
  if (req.kind === 'http' && req.body) out.push(`body ${octal(Buffer.from(req.body, 'utf8'))}`);
  return `${out.join('\n')}\n`;
}

/** For the java runner: one step per line, hex, read frame by frame as python does. */
export function javaRequest(req: ConnRequest): string {
  const out = common(req);
  for (const s of (req.steps ?? []) as ProtoStep[]) out.push(`step ${s.send || '-'} ${s.frame} ${s.tlsIf || '-'}`);
  if (req.kind === 'http' && req.body) out.push(`body ${Buffer.from(req.body, 'utf8').toString('hex')}`);
  return `${out.join('\n')}\n`;
}

// ── The runners ─────────────────────────────────────────────────────────────

/**
 * perl, core modules only: DNS, TCP, and one exchange — every send at once,
 * then read until the server has been quiet for half a second. The host cuts
 * the answer back into frames (`splitReplies`).
 */
export const PERL_SOCK = String.raw`
use strict; use warnings; use Socket qw(getaddrinfo getnameinfo SOCK_STREAM NI_NUMERICHOST NIx_NOSERV AI_CANONNAME);
my $HIRES = eval { require Time::HiRes; 1 };
my $NOW = $HIRES ? \&Time::HiRes::time : sub { CORE::time() };
my %r; while (my $l = <STDIN>) { chomp $l; my ($k, $v) = split / /, $l, 2; $r{$k} = defined $v ? $v : '' unless exists $r{$k}; }
my $T = $r{timeout} || 10; my $h = $r{host}; my $p = $r{port} || 0;
sub ms { $HIRES ? int(($NOW->() - $_[0]) * 1000) : -1 }
sub clean { my $e = shift; $e = '' unless defined $e; $e =~ s/[\r\n]+/ /g; $e =~ s/\s+$//; $e =~ s/^IO::Socket::\w+:\s*//; $e }
print "via dns perl\n";
my $t0 = $NOW->();
my ($err, @res) = getaddrinfo($h, $p, { socktype => SOCK_STREAM, flags => AI_CANONNAME });
if ($err) { print "dns err ", ms($t0), " ", clean("$err"), "\n"; exit 0 }
my %seen; my @a = grep { defined $_ && !$seen{$_}++ } map { my (undef, $ip) = getnameinfo($_->{addr}, NI_NUMERICHOST, NIx_NOSERV); $ip } @res;
print "dns ok ", ms($t0), " ", join(" ", @a[0 .. ($#a > 11 ? 11 : $#a)]), "\n";
print "dnscanon $res[0]{canonname}\n" if $res[0]{canonname} && $res[0]{canonname} ne $h;
exit 0 if $r{kind} eq 'dns';
print "via tcp perl\n";
my $cls = eval { require IO::Socket::IP; 'IO::Socket::IP' } || do { require IO::Socket::INET; 'IO::Socket::INET' };
$t0 = $NOW->();
my $s = $cls->new(PeerHost => $h, PeerPort => $p, Proto => 'tcp', Timeout => $T);
if (!$s) { print "tcp err ", ms($t0), " ", clean($@ || "$!"), "\n"; exit 0 }
print "tcp ok ", ms($t0), " $h:$p\n";
exit 0 unless $r{kind} eq 'proto';
my $send = defined $r{send} ? $r{send} : ''; $send =~ s/\\([0-7]{3})/chr(oct($1))/ge;
binmode $s; $t0 = $NOW->();
syswrite($s, $send) if length $send;
my $buf = ''; my $rin = ''; vec($rin, fileno($s), 1) = 1; my $deadline = $NOW->() + $T;
while (1) {
  my $wait = length($buf) ? 0.5 : $deadline - $NOW->(); last if $wait <= 0;
  my $rout = $rin; my $n = select($rout, undef, undef, $wait); last unless $n && $n > 0;
  my $got = sysread($s, my $chunk, 65536); last unless $got; $buf .= $chunk; last if length($buf) > 1048576;
}
close $s;
print "rawreply ", unpack("H*", $buf), "\n";
print length($buf) ? "proto ok " . ms($t0) . "\n" : "proto err " . ms($t0) . " no answer within " . $T . "s\n";
`;

/**
 * POSIX sh, run as `sh -c SCRIPT sh PLAN TMPDIR PERLSRC` with the request on
 * stdin. PLAN is `key=value` words from `planRunner`; nothing from the request
 * is ever evaluated — values reach tools as quoted arguments or as printf
 * input made only of octal escapes.
 */
export const SHELL_RUNNER = String.raw`
P="$1"; TMPD="$2"; PERLSRC="$3"
for kv in $P; do case $kv in sock=*) SOCK=${'$'}{kv#sock=};; tls=*) TLST=${'$'}{kv#tls=};; http=*) HTTPT=${'$'}{kv#http=};; dns=*) DNST=${'$'}{kv#dns=};; hex=*) HEXT=${'$'}{kv#hex=};; gnu=*) GNU=${'$'}{kv#gnu=};; esac; done
REQ=$(cat)
field() { printf '%s\n' "$REQ" | sed -n "s/^$1 //p" | head -n 1; }
KIND=$(field kind); HOST=$(field host); PORT=$(field port); T=$(field timeout); [ -n "$T" ] || T=10
hexenc() { case $HEXT in
  perl) perl -e 'binmode STDIN; local $/; my $d = <STDIN>; print unpack("H*", defined $d ? $d : "")';;
  od) od -An -v -tx1 | tr -d ' \n';;
  xxd) xxd -p | tr -d '\n';;
  hexdump) hexdump -v -e '/1 "%02x"';;
esac; }
now_ms() { t=$(date +%s%N 2>/dev/null); case $t in ''|*[!0-9]*) if [ "$HEXT" = perl ]; then perl -e 'my $f = eval { require Time::HiRes; \&Time::HiRes::time } || sub { time }; printf "%d", $f->() * 1000'; else echo $(( $(date +%s) * 1000 )); fi;; *) echo $(( t / 1000000 ));; esac; }
tmo() { if command -v timeout >/dev/null 2>&1; then timeout "$@"; else shift; "$@"; fi; }
WIN=$T; [ "$WIN" -gt 3 ] && WIN=3
# Whole seconds are no timing at all: say nothing (-1) rather than "0 ms".
COARSE=; case $(date +%s%N 2>/dev/null) in ''|*[!0-9]*) COARSE=1; [ "$HEXT" = perl ] && perl -MTime::HiRes -e1 2>/dev/null && COARSE=;; esac
el() { if [ -n "$COARSE" ]; then echo -1; else echo $(( $(now_ms) - $1 )); fi; }

do_dns() {
  case $DNST in
    getent) echo "via dns getent"; t0=$(now_ms); out=$(getent ahosts "$HOST" 2>&1); rc=$?;;
    nslookup) echo "via dns nslookup"; t0=$(now_ms); out=$(tmo "$T" nslookup "$HOST" 2>&1); rc=$?;;
    *) echo "dns skip not looked up on its own: no getent or nslookup here"; return 0;;
  esac
  echo "dnsraw $DNST $(el "$t0") $rc $(printf '%s' "$out" | hexenc)"
}

do_tcp() {
  echo "via tcp $SOCK"; t0=$(now_ms)
  if [ "$SOCK" = bash ]; then err=$(tmo "$T" bash -c 'exec 3<>"/dev/tcp/$1/$2"' _ "$HOST" "$PORT" 2>&1); rc=$?
  else err=$(tmo "$T" nc -z -w "$T" "$HOST" "$PORT" 2>&1); rc=$?; fi
  ms=$(el "$t0")
  if [ $rc -eq 0 ]; then echo "tcp ok $ms $HOST:$PORT"; return 0; fi
  { [ $rc -eq 124 ] || [ $rc -eq 143 ]; } && err="timed out after ${'$'}{T}s"
  [ -n "$err" ] || err="could not connect"
  echo "tcp err $ms $(printf '%s' "$err" | tail -n 1 | sed 's/^[^:]*: //')"; return 1
}

do_proto() {
  SEND=$(field send); echo "via proto $SOCK"; t0=$(now_ms)
  if [ "$SOCK" = bash ]; then
    got=$(tmo $((T + 2)) bash -c 'exec 3<>"/dev/tcp/$1/$2" || exit 3; printf "$3" >&3; timeout "$4" cat <&3' _ "$HOST" "$PORT" "$SEND" "$WIN" | hexenc)
  else
    got=$( { printf "$SEND"; sleep "$WIN"; } | tmo $((WIN + 2)) nc "$HOST" "$PORT" | hexenc)
  fi
  ms=$(el "$t0")
  echo "rawreply $got"
  if [ -n "$got" ]; then echo "proto ok $ms"; else echo "proto err $ms no answer within ${'$'}{WIN}s"; fi
}

do_tls() {
  echo "via tls openssl"; t0=$(now_ms)
  out=$(tmo "$T" openssl s_client -connect "$HOST:$PORT" -servername "$HOST" </dev/null 2>&1); rc=$?
  echo "tlsraw $(el "$t0") $rc $(printf '%s' "$out" | hexenc)"
  cert=$(printf '%s\n' "$out" | sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p' | openssl x509 -noout -subject -issuer -enddate 2>/dev/null)
  [ -n "$cert" ] && echo "x509raw $(printf '%s' "$cert" | hexenc)"
}

do_http() {
  URL=$(field url); METHOD=$(field method); PROXY=$(field proxy); BODY=$(field body); INSEC=$(field insecure)
  B="$TMPD/daakia-b.$$"; H="$TMPD/daakia-h.$$"; E="$TMPD/daakia-e.$$"; Q="$TMPD/daakia-q.$$"
  [ -n "$TMPD" ] || { B=/dev/null; H=/dev/null; E=/dev/null; }
  if [ -n "$BODY" ]; then [ -n "$TMPD" ] && printf "$BODY" > "$Q"; fi
  echo "via http $HTTPT"
  if [ "$HTTPT" = curl ]; then
    set -- -sS -o "$B" -D "$H" --max-time "$T" -H 'User-Agent: daakia-dk8s-conncheck' -w '%{http_code} %{time_namelookup} %{time_connect} %{time_appconnect} %{time_total} %{remote_ip} %{content_type}'
    if [ "$METHOD" = HEAD ]; then set -- "$@" -I; else set -- "$@" -X "$METHOD"; fi
    [ -n "$INSEC" ] && set -- "$@" -k
    [ -n "$PROXY" ] && set -- "$@" -x "$PROXY"
    [ -n "$BODY" ] && [ -n "$TMPD" ] && set -- "$@" --data-binary "@$Q"
    while IFS= read -r hd; do [ -n "$hd" ] && set -- "$@" -H "$hd"; done <<EOF
$(printf '%s\n' "$REQ" | sed -n 's/^header //p')
EOF
    meta=$(curl "$@" "$URL" 2>"$E"); rc=$?
    echo "curlraw $rc $(printf '%s' "$meta" | hexenc)- $(cat "$H" 2>/dev/null | hexenc)- $(head -c 4097 "$B" 2>/dev/null | hexenc)- $(cat "$E" 2>/dev/null | hexenc)-"
  else
    set -- -S -O "$B" -T "$T" -U daakia-dk8s-conncheck
    if [ "$GNU" = 1 ]; then
      set -- "$@" --method="$METHOD" --content-on-error --tries=1
      [ -n "$BODY" ] && [ -n "$TMPD" ] && set -- "$@" --body-file="$Q"
      [ -n "$INSEC" ] && set -- "$@" --no-check-certificate
      [ -n "$PROXY" ] && set -- "$@" -e use_proxy=yes -e "http_proxy=$PROXY" -e "https_proxy=$PROXY"
    else
      [ "$METHOD" = POST ] && [ -n "$TMPD" ] && set -- "$@" --post-file="$Q"
      [ -n "$INSEC" ] && set -- "$@" --no-check-certificate
    fi
    while IFS= read -r hd; do [ -n "$hd" ] && set -- "$@" --header="$hd"; done <<EOF
$(printf '%s\n' "$REQ" | sed -n 's/^header //p')
EOF
    t0=$(now_ms)
    if [ -n "$PROXY" ] && [ "$GNU" != 1 ]; then http_proxy="$PROXY" https_proxy="$PROXY" wget "$@" "$URL" 2>"$E"; rc=$?
    else wget "$@" "$URL" 2>"$E"; rc=$?; fi
    echo "wgetraw $rc $(el "$t0") $(cat "$E" 2>/dev/null | hexenc)- $(head -c 4097 "$B" 2>/dev/null | hexenc)-"
  fi
  [ -n "$TMPD" ] && rm -f "$B" "$H" "$E" "$Q"
  if [ -z "$PROXY" ]; then
    case $URL in https:*) pe=${'$'}{https_proxy:-${'$'}{HTTPS_PROXY:-}};; *) pe=${'$'}{http_proxy:-${'$'}{HTTP_PROXY:-}};; esac
    [ -n "$pe" ] && echo "proxy env $pe"
  else echo "proxy given $PROXY"; fi
}

case $KIND in
  http) do_http;;
  dns) if [ "$SOCK" = perl ]; then printf '%s\n' "$REQ" | perl -e "$PERLSRC"; else do_dns; fi;;
  tcp|proto)
    if [ "$SOCK" = perl ] && { [ "$KIND" = proto ] || [ -z "$(field tls)" ]; }; then printf '%s\n' "$REQ" | perl -e "$PERLSRC"
    elif [ "$KIND" = tcp ] && [ -n "$(field tls)" ]; then
      if [ "$SOCK" = perl ]; then printf '%s\n' "$REQ" | perl -e "$PERLSRC"; else do_dns; fi
      do_tls
    else do_dns; do_tcp && [ "$KIND" = proto ] && do_proto; fi;;
esac
exit 0
`;

/** The argv for the shell runner; the plan is our own words, the folder the container's own answer. */
export function shellArgs(t: PodTarget, plan: RunnerPlan): string[] {
  const words = [
    plan.sock && `sock=${plan.sock}`, plan.tls && `tls=${plan.tls}`, plan.http && `http=${plan.http}`,
    plan.dns && `dns=${plan.dns}`, plan.hex && `hex=${plan.hex}`, plan.gnuWget && 'gnu=1',
  ].filter(Boolean).join(' ');
  return execArgsWithStdin(t, ['sh', '-c', SHELL_RUNNER, 'sh', words, plan.tmp ?? '', PERL_SOCK]);
}

/**
 * Java 11+: one source file, run without compiling first. Every step native,
 * frame by frame like python, including PostgreSQL's switch to TLS.
 */
export const JAVA_RUNNER = String.raw`
import java.io.*; import java.net.*; import java.net.http.*; import java.security.cert.X509Certificate; import java.time.Duration; import java.util.*; import javax.net.ssl.*;
public class DaakiaConn {
  static PrintStream o = System.out; static int T;
  static long now() { return System.nanoTime() / 1000000L; }
  static String clean(Throwable e) { String m = e.getMessage(); if (m == null || m.isEmpty()) m = e.getClass().getSimpleName(); return m.replaceAll("[\\r\\n]+", " "); }
  static String hex(byte[] b, int n) { StringBuilder s = new StringBuilder(); for (int i = 0; i < n; i++) s.append(String.format("%02x", b[i] & 0xff)); return s.toString(); }
  static byte[] unhex(String s) { byte[] b = new byte[s.length() / 2]; for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16); return b; }
  static SSLContext trustAll() throws Exception {
    TrustManager[] tm = { new X509TrustManager() { public void checkClientTrusted(X509Certificate[] c, String a) {} public void checkServerTrusted(X509Certificate[] c, String a) {} public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; } } };
    SSLContext c = SSLContext.getInstance("TLS"); c.init(null, tm, new java.security.SecureRandom()); return c;
  }
  public static void main(String[] a) {
    Map<String, String> r = new HashMap<>(); List<String[]> steps = new ArrayList<>(); List<String> hdrs = new ArrayList<>();
    try {
      BufferedReader in = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
      for (String l; (l = in.readLine()) != null;) {
        int i = l.indexOf(' '); String k = i < 0 ? l : l.substring(0, i), v = i < 0 ? "" : l.substring(i + 1);
        if (k.equals("step")) steps.add(v.split(" ")); else if (k.equals("header")) hdrs.add(v); else r.putIfAbsent(k, v);
      }
      T = Integer.parseInt(r.getOrDefault("timeout", "10")) * 1000;
      String kind = r.getOrDefault("kind", "http");
      if (kind.equals("http")) http(r, hdrs); else sock(kind, r, steps);
    } catch (Throwable e) { o.println("fatal " + clean(e)); }
    o.flush();
  }
  static boolean dns(String host) {
    long t = now();
    try {
      LinkedHashSet<String> s = new LinkedHashSet<>(); for (InetAddress x : InetAddress.getAllByName(host)) s.add(x.getHostAddress());
      o.println("dns ok " + (now() - t) + " " + String.join(" ", s)); return true;
    } catch (Exception e) { o.println("dns err " + (now() - t) + " " + clean(e)); return false; }
  }
  static Socket tcp(String host, int port) {
    long t = now();
    try { Socket s = new Socket(); s.connect(new InetSocketAddress(host, port), T); s.setSoTimeout(T); o.println("tcp ok " + (now() - t) + " " + host + ":" + port); return s; }
    catch (Exception e) { o.println("tcp err " + (now() - t) + " " + clean(e)); return null; }
  }
  static SSLSocket tls(Socket raw, String host, int port, boolean insecure) {
    long t = now();
    try {
      SSLSocketFactory f = insecure ? trustAll().getSocketFactory() : (SSLSocketFactory) SSLSocketFactory.getDefault();
      SSLSocket s = (SSLSocket) f.createSocket(raw, host, port, true);
      if (!insecure) { SSLParameters p = s.getSSLParameters(); p.setEndpointIdentificationAlgorithm("HTTPS"); s.setSSLParameters(p); }
      s.startHandshake(); SSLSession ss = s.getSession();
      o.println("tls ok " + (now() - t)); o.println("tlsf version " + ss.getProtocol()); o.println("tlsf cipher " + ss.getCipherSuite()); o.println("tlsf verified " + !insecure);
      try { X509Certificate c = (X509Certificate) ss.getPeerCertificates()[0];
        o.println("tlsf subject " + c.getSubjectX500Principal().getName()); o.println("tlsf issuer " + c.getIssuerX500Principal().getName()); o.println("tlsf notAfter " + c.getNotAfter()); } catch (Exception e) {}
      return s;
    } catch (Exception e) { o.println("tls err " + (now() - t) + " " + clean(e)); try { raw.close(); } catch (Exception x) {} return null; }
  }
  static byte[] n(DataInputStream in, int n) throws IOException { byte[] b = new byte[Math.max(0, n)]; in.readFully(b); return b; }
  static byte[] cat(byte[] a, byte[] b) { byte[] c = Arrays.copyOf(a, a.length + b.length); System.arraycopy(b, 0, c, a.length, b.length); return c; }
  static int be(byte[] b, int at, int len) { int v = 0; for (int i = 0; i < len; i++) v = (v << 8) | (b[at + i] & 0xff); return v; }
  static int le(byte[] b, int at, int len) { int v = 0; for (int i = len - 1; i >= 0; i--) v = (v << 8) | (b[at + i] & 0xff); return v; }
  static final int CAP = 1 << 20;
  static byte[] frame(DataInputStream in, String f) throws IOException {
    switch (f) {
      case "byte": return n(in, 1);
      case "line": { ByteArrayOutputStream b = new ByteArrayOutputStream(); int c, p = -1; while (b.size() < 4096 && (c = in.read()) >= 0) { b.write(c); if (p == 13 && c == 10) break; p = c; } if (b.size() == 0) throw new EOFException("the server closed the connection"); return b.toByteArray(); }
      case "mysql": { byte[] h = n(in, 4); return cat(h, n(in, Math.min(le(h, 0, 3), CAP))); }
      case "tds": { byte[] h = n(in, 8); return cat(h, n(in, be(h, 2, 2) - 8)); }
      case "len4be": { byte[] h = n(in, 4); return cat(h, n(in, Math.min(be(h, 0, 4), CAP))); }
      case "len4le": { byte[] h = n(in, 4); return cat(h, n(in, Math.min(le(h, 0, 4), CAP) - 4)); }
      case "amqp": { byte[] h = n(in, 7); if (h[0] == 'A' && h[1] == 'M') return cat(h, n(in, 1)); return cat(h, n(in, Math.min(be(h, 3, 4), CAP) + 1)); }
      case "pg": { byte[] got = new byte[0]; while (got.length < 65536) { byte[] t = n(in, 1); byte[] h = n(in, 4); byte[] body = n(in, Math.min(be(h, 0, 4), CAP) - 4); got = cat(cat(cat(got, t), h), body);
        if (t[0] == 'E' || t[0] == 'Z') break; if (t[0] == 'R' && be(body, 0, 4) != 0) break; } return got; }
      default: { byte[] b = new byte[4096]; int k = in.read(b); return Arrays.copyOf(b, Math.max(0, k)); }
    }
  }
  static void sock(String kind, Map<String, String> r, List<String[]> steps) throws Exception {
    String host = r.get("host"); int port = Integer.parseInt(r.getOrDefault("port", "0"));
    if (!dns(host) || kind.equals("dns")) return;
    Socket s = tcp(host, port); if (s == null) return;
    if (kind.equals("tcp")) { if (r.containsKey("tls")) { SSLSocket x = tls(s, host, port, r.containsKey("insecure")); if (x != null) x.close(); } else s.close(); return; }
    long t = now();
    try {
      for (String[] st : steps) {
        if (!st[0].equals("-")) { s.getOutputStream().write(unhex(st[0])); s.getOutputStream().flush(); }
        byte[] got = frame(new DataInputStream(s.getInputStream()), st[1]);
        o.println("reply " + hex(got, got.length));
        if (!st[2].equals("-") && got.length > 0 && got[0] == unhex(st[2])[0]) {
          Socket up = tls(s, host, port, true);
          if (up == null) { o.println("proto err " + (now() - t) + " the TLS handshake failed"); return; }
          s = up;
        }
      }
      o.println("proto ok " + (now() - t));
    } catch (Exception e) { o.println("proto err " + (now() - t) + " " + clean(e)); }
    finally { try { s.close(); } catch (Exception e) {} }
  }
  static String env(String scheme) {
    for (String k : new String[] { scheme + "_proxy", scheme.toUpperCase() + "_PROXY" }) { String v = System.getenv(k); if (v != null && !v.isEmpty()) return v; }
    return null;
  }
  static void http(Map<String, String> r, List<String> hdrs) throws Exception {
    URI u = new URI(r.get("url")); String scheme = u.getScheme(); int port = u.getPort() > 0 ? u.getPort() : scheme.equals("https") ? 443 : 80;
    String method = r.getOrDefault("method", "GET"); boolean insecure = r.containsKey("insecure");
    String proxy = r.get("proxy"); String from = "given";
    if (proxy == null) { proxy = env(scheme); from = "env"; }
    URI px = null;
    if (proxy != null) { o.println("proxy " + from + " " + proxy); px = new URI(proxy.contains("://") ? proxy : "http://" + proxy); }
    String rh = px != null ? px.getHost() : u.getHost(); int rp = px != null ? (px.getPort() > 0 ? px.getPort() : 80) : port;
    if (!dns(rh)) return; Socket s = tcp(rh, rp); if (s == null) return; s.close();
    if (insecure) System.setProperty("jdk.internal.httpclient.disableHostnameVerification", "true");
    HttpClient.Builder b = HttpClient.newBuilder().connectTimeout(Duration.ofMillis(T)).followRedirects(HttpClient.Redirect.NORMAL);
    if (px != null) b.proxy(ProxySelector.of(new InetSocketAddress(px.getHost(), rp)));
    if (insecure) b.sslContext(trustAll());
    HttpRequest.Builder q = HttpRequest.newBuilder(u).timeout(Duration.ofMillis(T)).setHeader("User-Agent", "daakia-dk8s-conncheck");
    for (String h : hdrs) { int i = h.indexOf(':'); if (i <= 0) continue;
      try { q.setHeader(h.substring(0, i).trim(), h.substring(i + 1).trim()); } catch (IllegalArgumentException e) { o.println("note http " + h.substring(0, i).trim() + " is set by Java itself, so it was left out"); } }
    byte[] body = r.containsKey("body") ? unhex(r.get("body")) : null;
    q.method(method, body != null ? HttpRequest.BodyPublishers.ofByteArray(body) : HttpRequest.BodyPublishers.noBody());
    long t = now();
    try {
      HttpResponse<InputStream> resp = b.build().send(q.build(), HttpResponse.BodyHandlers.ofInputStream());
      o.println("http ok " + (now() - t) + " " + resp.statusCode());
      resp.headers().firstValue("server").ifPresent(v -> o.println("httpf server " + v));
      resp.headers().firstValue("content-type").ifPresent(v -> o.println("httpf contentType " + v));
      for (Map.Entry<String, List<String>> e : resp.headers().map().entrySet()) for (String v : e.getValue()) o.println("httph " + e.getKey() + ": " + v.replaceAll("[\\r\\n]+", " "));
      try (InputStream in = resp.body()) { if (!method.equals("HEAD")) { byte[] got = in.readNBytes(4097); o.println("preview " + hex(got, got.length)); } }
    } catch (Exception e) { o.println("http err " + (now() - t) + " " + clean(e)); }
  }
}
`;

/** Write the source to the container's folder, run it, remove it — the folder and source as arguments, never shell words. */
export function javaArgs(t: PodTarget, tmp: string): string[] {
  const script = 'f="$1/daakia-conn-$$.java"; printf "%s" "$2" > "$f" || { echo "fatal could not write to $1"; exit 0; }; '
    + 'java -XX:TieredStopAtLevel=1 -Xshare:auto "$f"; rc=$?; rm -f "$f"; exit $rc';
  return execArgsWithStdin(t, ['sh', '-c', script, 'sh', tmp, JAVA_RUNNER]);
}

// ── What the tools printed, read ────────────────────────────────────────────

/** A runner's milliseconds; a negative one means it could not time the step (perl without Time::HiRes). */
const msOf = (s: string | undefined) => { const n = Number(s); return Number.isFinite(n) && n >= 0 ? n : undefined; };
const fromHex = (h: string | undefined) => Buffer.from(/^[0-9a-f]*$/i.test(h ?? '') ? (h ?? '') : '', 'hex');
const text = (h: string | undefined) => fromHex(h).toString('utf8');

/** getent ahosts, or nslookup (glibc's or busybox's), read into the DNS step. */
export function parseDnsTool(tool: string, rc: number, out: string, host: string): ConnResult['dns'] {
  if (tool === 'getent') {
    const lines = out.split(/\r?\n/).map(l => l.trim().split(/\s+/)).filter(p => p[0] && /^[0-9a-f.:]+$/i.test(p[0]));
    if (rc !== 0 || !lines.length) return { ok: false, host, error: `could not resolve ${host}` };
    const addresses = [...new Set(lines.map(p => p[0]))].slice(0, 12);
    const canonical = lines.find(p => p[2])?.[2];
    return { ok: true, host, addresses, ...(canonical && canonical !== host ? { canonical } : {}) };
  }
  const afterName = out.split(/^Name:\s*/m).slice(1).join('\n');
  const addresses = [...new Set([...afterName.matchAll(/^Address(?:\s+\d+)?:\s*([0-9a-f.:]+)/gim)].map(m => m[1].replace(/#\d+$/, '')))].slice(0, 12);
  if (!addresses.length) {
    const why = /(?:server )?can't find[^\n]*|NXDOMAIN|SERVFAIL|timed out[^\n]*/i.exec(out)?.[0];
    return { ok: false, host, error: why ? why.trim() : `could not resolve ${host}` };
  }
  const canonical = /^Name:\s*(\S+)/m.exec(out)?.[1];
  return { ok: true, host, addresses, ...(canonical && canonical !== host ? { canonical } : {}) };
}

/** `openssl s_client` and `openssl x509 -subject -issuer -enddate`, read into the TLS step. */
export function parseSClient(out: string, x509: string, ms: number | undefined, insecure: boolean): { tcpOk: boolean; tcpError?: string; tls: NonNullable<ConnResult['tls']> } {
  const tcpOk = /^CONNECTED\(/m.test(out);
  const version = /^\s*Protocol\s*:\s*(\S+)/m.exec(out)?.[1] ?? /New, (TLSv[\d.]+|SSLv\d)/.exec(out)?.[1];
  const cipher = /^\s*Cipher\s*:\s*(\S+)/m.exec(out)?.[1] ?? /Cipher is (\S+)/.exec(out)?.[1];
  const verify = /Verify return code:\s*(\d+)\s*\(([^)]*)\)/.exec(out);
  const shook = !!cipher && cipher !== '0000' && cipher !== '(NONE)';
  const subject = /^subject\s*=\s*(.+)$/m.exec(x509)?.[1]?.trim();
  const issuer = /^issuer\s*=\s*(.+)$/m.exec(x509)?.[1]?.trim();
  const notAfter = /^notAfter\s*=\s*(.+)$/m.exec(x509)?.[1]?.trim();
  const verified = !!verify && verify[1] === '0';
  if (!tcpOk) {
    const why = /(Connection refused|Connection timed out|No route to host|Name or service not known|nodename nor servname|Temporary failure in name resolution)/i.exec(out)?.[1]
      ?? /connect:errno=\d+/.exec(out)?.[0];
    return { tcpOk: false, tcpError: why ?? 'could not connect', tls: { ok: false, ms, error: 'not reached' } };
  }
  if (!shook) {
    const why = /:error:[^:]*:[^:]*:[^:]*:([^:\n]+)/.exec(out)?.[1] ?? /alert ([a-z ]+)/i.exec(out)?.[1] ?? 'the TLS handshake failed';
    return { tcpOk: true, tls: { ok: false, ms, error: why.trim() } };
  }
  const tls: NonNullable<ConnResult['tls']> = {
    ok: insecure || verified, ms, verified: !insecure && verified,
    ...(version ? { version } : {}), ...(cipher ? { cipher } : {}),
    ...(subject ? { subject } : {}), ...(issuer ? { issuer } : {}), ...(notAfter ? { notAfter } : {}),
  };
  if (!insecure && !verified) tls.error = `certificate verify failed: ${verify?.[2] ?? 'unknown reason'}`;
  return { tcpOk: true, tls };
}

const STATUS: Record<number, string> = {
  200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found', 304: 'Not Modified',
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 409: 'Conflict',
  415: 'Unsupported Media Type', 429: 'Too Many Requests', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout',
};

function preview(body: Buffer, method: string | undefined, http: ConnResult['http']): void {
  if (method === 'HEAD') return;
  const shown = body.subarray(0, 4096);
  http.bytes = shown.length;
  http.preview = shown.toString('utf8') + (body.length > 4096 ? '\n...' : '');
}

/** The status line, Server and Content-Type from a header dump (the last block, after any redirects). */
export function readHeaders(raw: string): { status?: number; reason?: string; server?: string; contentType?: string; headers: { key: string; value: string }[] } {
  const blocks = raw.split(/\r?\n\r?\n/).map(b => b.trim()).filter(b => /^\s*HTTP\/[\d.]+ \d{3}/.test(b));
  const last = blocks[blocks.length - 1] ?? '';
  const lines = last.split(/\r?\n/).map(l => l.replace(/^\s+/, ''));
  const m = /^HTTP\/[\d.]+ (\d{3})(?: (.*))?$/.exec(lines[0] ?? '');
  const headers = lines.slice(1).map(l => { const i = l.indexOf(':'); return i > 0 ? { key: l.slice(0, i).trim(), value: l.slice(i + 1).trim() } : undefined; })
    .filter((h): h is { key: string; value: string } => !!h).slice(0, 80);
  const get = (k: string) => headers.find(h => h.key.toLowerCase() === k)?.value;
  return { ...(m ? { status: Number(m[1]), reason: m[2]?.trim() || STATUS[Number(m[1])] } : {}), server: get('server'), contentType: get('content-type'), headers };
}

const CURL_TLS = new Set([35, 51, 53, 54, 58, 59, 60, 64, 66, 77, 80, 82, 83, 90, 91]);

/** curl's `-w` line, its header dump, the first 4 KB and its error, into the DNS, TCP and HTTP steps. */
export function parseCurl(out: ConnResult, rc: number, meta: string, head: string, body: Buffer, err: string, method: string | undefined): void {
  const [code, tDns, tConn, tTls, tAll, ip, ...ct] = meta.trim().split(' ');
  const sec = (s: string | undefined) => Math.max(0, Math.round(Number(s ?? 0) * 1000));
  const status = Number(code) || 0;
  const why = err.trim().split(/\r?\n/).pop()?.replace(/^curl: \(\d+\)\s*/, '') || `curl stopped with exit code ${rc}`;
  const d = sec(tDns), c = sec(tConn), s = sec(tTls), a = sec(tAll);
  if (rc === 6 || rc === 5) { out.dns = { ...out.dns, ok: false, ms: d || undefined, error: why }; return; }
  out.dns = { ...out.dns, ok: true, ...(d ? { ms: d } : {}), ...(ip && !out.proxy ? { addresses: [ip] } : { note: 'resolved by curl' }) };
  if (rc === 7 || (rc === 28 && !c)) { out.tcp = { ...out.tcp, ok: false, error: rc === 28 ? 'timed out' : why }; return; }
  out.tcp = { ...out.tcp, ok: true, ...(c ? { ms: Math.max(0, c - d) } : {}) };
  const h = readHeaders(head);
  if (status > 0) {
    out.http = { ...out.http, ok: true, ms: Math.max(0, a - Math.max(c, s)), status, reason: h.reason ?? STATUS[status],
      ...(h.server ? { server: h.server } : {}), contentType: h.contentType ?? (ct.join(' ') || undefined), ...(h.headers.length ? { headers: h.headers } : {}) };
    preview(body, method, out.http);
    return;
  }
  out.http = { ...out.http, ok: false, error: CURL_TLS.has(rc) ? `TLS: ${why}` : rc === 28 ? 'timed out waiting for an answer' : why };
}

/** wget -S's stderr (headers and errors together) and the first 4 KB, into the steps. */
export function parseWget(out: ConnResult, rc: number, ms: number | undefined, err: string, body: Buffer, method: string | undefined): void {
  const h = readHeaders(err.replace(/^\s*(HTTP\/[\d.]+ \d{3})/gm, '\n$1'));
  if (h.status) {
    out.dns = { ...out.dns, ok: true, note: 'resolved by wget' };
    out.tcp = { ...out.tcp, ok: true };
    out.http = { ...out.http, ok: true, ms, status: h.status, reason: h.reason, ...(h.server ? { server: h.server } : {}), ...(h.contentType ? { contentType: h.contentType } : {}), ...(h.headers.length ? { headers: h.headers } : {}) };
    preview(body, method, out.http);
    return;
  }
  const line = err.split(/\r?\n/).map(l => l.trim()).filter(Boolean).pop() ?? `wget stopped with exit code ${rc}`;
  if (/resolve|bad address|unknown host|Name or service/i.test(err)) { out.dns = { ...out.dns, ok: false, error: line.replace(/^wget:\s*/, '') }; return; }
  out.dns = { ...out.dns, ok: true, note: 'resolved by wget' };
  if (/refused|timed out|No route|unreachable|can't connect/i.test(err) && !/SSL|TLS|certificate/i.test(err)) { out.tcp = { ...out.tcp, ok: false, error: line.replace(/^wget:\s*/, '') }; return; }
  out.tcp = { ...out.tcp, ok: true };
  out.http = { ...out.http, ok: false, error: /SSL|TLS|certificate/i.test(err) ? `TLS: ${line.replace(/^wget:\s*/, '')}` : line.replace(/^wget:\s*/, '') };
}

const VIA_NAME: Record<string, string> = { perl: 'perl', bash: 'bash', nc: 'nc', openssl: 'openssl', curl: 'curl', wget: 'wget', getent: 'getent', nslookup: 'nslookup' };

/**
 * A java or shell runner's lines, read into the same ConnResult python
 * prints — then read the way python's is (`interpretConn`).
 */
export function parseRunner(stdout: string, req: ConnRequest, runner: 'java' | 'shell'): ConnResult | { error: string } {
  const w = whereOf(req);
  const out: ConnResult = {
    kind: req.kind, url: req.url, ...(req.kind === 'http' ? { method: req.method ?? 'GET' } : {}),
    dns: { ok: false, host: w.host }, tcp: { ok: false, ...(w.port ? { to: `${w.host}:${w.port}` } : {}) }, http: { ok: false }, ok: false,
    ...(req.kind === 'proto' && req.protocol ? { protocol: req.protocol } : {}),
  };
  const via = new Set<string>(runner === 'java' ? ['java'] : []);
  const replies: string[] = [];
  let raw: Buffer | undefined;
  let tlsMs: number | undefined; let tlsOut = ''; let x509 = '';
  let sawTlsRaw = false; let sawTcp = false;
  const notes: string[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const [tag, a, b, ...rest] = line.trim().split(' ');
    const tail = [b, ...rest].filter(x => x !== undefined).join(' ');
    const after = (n: number) => line.trim().split(' ').slice(n).join(' ');
    switch (tag) {
      case 'fatal': return { error: after(1) || 'The check stopped.' };
      case 'via': if (VIA_NAME[b]) via.add(VIA_NAME[b]); break;
      case 'dns':
        if (a === 'ok') out.dns = { ...out.dns, ok: true, ms: msOf(b), addresses: rest.filter(Boolean).slice(0, 12) };
        else if (a === 'err') out.dns = { ...out.dns, ok: false, ms: msOf(b), error: after(3) };
        else if (a === 'skip') out.dns = { ...out.dns, ok: true, note: after(2) };
        break;
      case 'dnscanon': if (a && a !== w.host) out.dns.canonical = a; break;
      case 'dnsraw': { const d = parseDnsTool(a, Number(rest[0]), text(rest[1]), w.host); out.dns = { ...d, ms: msOf(b) }; break; }
      case 'tcp':
        sawTcp = true;
        if (a === 'ok') out.tcp = { ...out.tcp, ok: true, ms: msOf(b), to: after(3) || out.tcp.to };
        else out.tcp = { ...out.tcp, ok: false, ms: msOf(b), error: after(3) };
        break;
      case 'tls':
        out.tls = a === 'ok' ? { ...(out.tls ?? {}), ok: true, ms: msOf(b) } : { ...(out.tls ?? {}), ok: false, ms: msOf(b), error: after(3) };
        break;
      case 'tlsf': {
        const v = after(2);
        out.tls = out.tls ?? { ok: false };
        if (a === 'verified') out.tls.verified = v === 'true';
        else if (a === 'version' || a === 'cipher' || a === 'subject' || a === 'issuer' || a === 'notAfter') (out.tls as unknown as Record<string, unknown>)[a] = v;
        break;
      }
      case 'tlsraw': sawTlsRaw = true; tlsMs = msOf(a); tlsOut = text(rest[0]); break;
      case 'x509raw': x509 = text(a); break;
      case 'reply': replies.push(a ?? ''); break;
      case 'rawreply': raw = fromHex(a); break;
      case 'proto':
        out.proto = { ...(out.proto ?? {}), ok: a === 'ok', ms: msOf(b), ...(a !== 'ok' ? { error: after(3) } : {}) };
        break;
      case 'http':
        if (a === 'ok') out.http = { ...out.http, ok: true, ms: msOf(b), status: Number(rest[0]), reason: STATUS[Number(rest[0])] };
        else out.http = { ...out.http, ok: false, ms: msOf(b), error: after(3) };
        break;
      case 'httpf': if (a === 'server') out.http.server = after(2); else if (a === 'contentType') out.http.contentType = after(2); break;
      case 'httph': {
        const kv = after(1); const i = kv.indexOf(':');
        if (i > 0) (out.http.headers ??= []).push({ key: kv.slice(0, i).trim(), value: kv.slice(i + 1).trim() });
        break;
      }
      case 'preview': preview(fromHex(a), req.method, out.http); break;
      case 'proxy': if (b) { out.proxy = tail; out.proxyFrom = a === 'given' ? 'given' : 'env'; } break;
      case 'note': notes.push(after(2)); break;
      case 'curlraw': {
        const parts = after(2).split('- ');
        const [metaH, headH, bodyH, errH] = [parts[0], parts[1], parts[2], (parts[3] ?? '').replace(/-$/, '')];
        parseCurl(out, Number(a), text(metaH), text(headH), fromHex(bodyH), text(errH), req.method);
        break;
      }
      case 'wgetraw': {
        const parts = after(3).split('- ');
        parseWget(out, Number(a), msOf(b), text(parts[0]), fromHex((parts[1] ?? '').replace(/-$/, '')), req.method);
        break;
      }
      default: break;
    }
  }
  if (sawTlsRaw) {
    const r = parseSClient(tlsOut, x509, tlsMs, !!req.insecure);
    if (!sawTcp) out.tcp = r.tcpOk ? { ...out.tcp, ok: true } : { ...out.tcp, ok: false, error: r.tcpError };
    if (!out.dns.ok && !out.dns.error) out.dns = { ...out.dns, ok: r.tcpOk || !/resol|Name or service|nodename/i.test(r.tcpError ?? ''), note: 'resolved by openssl' };
    if (out.tcp.ok) out.tls = r.tls;
  }
  if (req.kind === 'proto' && req.protocol && isProtocol(req.protocol)) {
    const got = raw ? splitReplies(plainSteps(req.protocol), raw) : replies;
    out.proto = { ok: out.proto?.ok ?? false, ...(out.proto ?? {}), replies: got };
  }
  if (notes.length && req.kind === 'http') out.http.note = notes.join(' ');
  out.ok = req.kind === 'dns' ? out.dns.ok
    : req.kind === 'tcp' ? out.tcp.ok && (req.tls ? !!out.tls?.ok : true)
    : req.kind === 'proto' ? !!out.proto?.ok
    : out.http.ok;
  out.via = [...via].join(' + ') || runner;
  if (!out.dns.ok && !out.dns.error && !out.dns.note && out.tcp.ok) out.dns = { ...out.dns, ok: true };
  return interpretConn(out);
}

export { PROTOCOLS };
