export default function SignIn({ searchParams }: { searchParams: { error?: string; next?: string } }) {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <form method="post" action="/api/session" className="w-full max-w-sm rounded-2xl border border-[#222] bg-surface p-8">
        <p className="text-xs tracking-widest uppercase text-muted">Bryant Dental</p>
        <h1 className="mt-2 mb-7 text-2xl font-semibold text-white">Sales dashboard</h1>
        <input type="hidden" name="next" value={searchParams.next || '/'} />
        <label className="block text-sm text-white">Username
          <input className="mt-2 mb-4 block w-full rounded-lg border border-[#333] bg-black px-3 py-3" autoComplete="username" name="user" required />
        </label>
        <label className="block text-sm text-white">Password
          <input className="mt-2 block w-full rounded-lg border border-[#333] bg-black px-3 py-3" name="password" type="password" autoComplete="current-password" required />
        </label>
        {searchParams.error && <p role="alert" className="mt-4 text-sm text-red-300">Check your username and password and try again.</p>}
        <button className="mt-6 w-full rounded-lg bg-white py-3 text-sm font-semibold text-black hover:bg-neutral-200" type="submit">Sign in</button>
      </form>
    </main>
  );
}
