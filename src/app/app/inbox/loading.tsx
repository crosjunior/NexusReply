export default function InboxLoading() {
  return (
    <div className="flex h-[calc(100vh-4rem)] animate-pulse" aria-busy="true" aria-label="Carregando Inbox">
      <div className="w-full max-w-sm border-e border-gray-200 p-4 space-y-3 dark:border-gray-800">
        <div className="h-6 w-36 rounded bg-gray-200 dark:bg-gray-800" />
        <div className="h-9 w-full rounded-lg bg-gray-100 dark:bg-gray-800/70" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-3 rounded-xl p-2.5">
            <div className="h-10 w-10 shrink-0 rounded-full bg-gray-200 dark:bg-gray-800" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-32 rounded bg-gray-200 dark:bg-gray-800" />
              <div className="h-3 w-48 rounded bg-gray-100 dark:bg-gray-800/70" />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden flex-1 flex-col justify-between p-6 md:flex">
        <div className="h-12 w-64 rounded-xl bg-gray-100 dark:bg-gray-800/70" />
        <div className="h-12 w-full rounded-xl bg-gray-100 dark:bg-gray-800/70" />
      </div>
    </div>
  );
}
