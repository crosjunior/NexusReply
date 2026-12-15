export default function AppLoading() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8 animate-pulse" aria-busy="true" aria-label="Carregando página">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-3 w-24 rounded bg-gray-200 dark:bg-gray-800" />
          <div className="h-7 w-56 rounded-lg bg-gray-200 dark:bg-gray-800" />
          <div className="h-4 w-80 max-w-full rounded bg-gray-100 dark:bg-gray-800/70" />
        </div>
        <div className="h-9 w-32 rounded-lg bg-gray-200 dark:bg-gray-800" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card space-y-2 p-4">
            <div className="h-3 w-24 rounded bg-gray-200 dark:bg-gray-800" />
            <div className="h-7 w-20 rounded bg-gray-200 dark:bg-gray-800" />
            <div className="h-3 w-32 rounded bg-gray-100 dark:bg-gray-800/70" />
          </div>
        ))}
      </div>

      <div className="card divide-y divide-gray-100 dark:divide-gray-800">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-3.5">
            <div className="h-9 w-9 shrink-0 rounded-lg bg-gray-200 dark:bg-gray-800" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-48 max-w-full rounded bg-gray-200 dark:bg-gray-800" />
              <div className="h-3 w-72 max-w-full rounded bg-gray-100 dark:bg-gray-800/70" />
            </div>
            <div className="h-6 w-16 rounded bg-gray-100 dark:bg-gray-800/70" />
          </div>
        ))}
      </div>
    </div>
  );
}
