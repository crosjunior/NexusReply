export default function DealsLoading() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8 animate-pulse" aria-busy="true" aria-label="Carregando Negócios">
      <div className="flex items-center justify-between">
        <div className="h-8 w-52 rounded-lg bg-gray-200 dark:bg-gray-800" />
        <div className="h-9 w-36 rounded-lg bg-gray-200 dark:bg-gray-800" />
      </div>
      <div className="grid gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((col) => (
          <div key={col} className="card space-y-3 p-3.5">
            <div className="h-4 w-28 rounded bg-gray-200 dark:bg-gray-800" />
            {[0, 1, 2].map((card) => (
              <div key={card} className="h-24 rounded-xl bg-gray-100 dark:bg-gray-800/70" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
