"use client";

import { useState, type ReactNode } from "react";
import { groupIntoColumns } from "@/lib/kanban";

export type KanbanColumn<K extends string> = {
  key: K;
  label: string;
  /** 列为空时显示的说明。 */
  empty?: string;
};

/**
 * 按状态分列的看板：每列显示标题、条数和卡片，桌面端可以把卡片拖到其他列。
 * 列平分看板宽度（每列至少 260px），放不下时横向滚动；列内容超过 70vh 时在列内滚动。拖拽只是快捷方式，卡片自身仍需提供改状态的控件（触屏设备无法拖拽）。
 * @param props.columns 列定义，按显示顺序排列。
 * @param props.items 全部条目。
 * @param props.columnOf 返回条目所在列。
 * @param props.getId 返回条目的唯一 id。
 * @param props.renderCard 渲染卡片内容（外层的可拖拽 li 由看板提供）。
 * @param props.canMove 可选，判断条目能否放进某列；不能时该列不接收拖放。默认允许拖到其他任意列。
 * @param props.onMove 条目被拖放到其他列时调用。
 * @param props.ariaLabel 看板的无障碍名称。
 */
export function KanbanBoard<T, K extends string>({
  columns,
  items,
  columnOf,
  getId,
  renderCard,
  canMove,
  onMove,
  ariaLabel,
}: {
  columns: KanbanColumn<K>[];
  items: T[];
  columnOf: (item: T) => K;
  getId: (item: T) => string;
  renderCard: (item: T) => ReactNode;
  canMove?: (item: T, to: K) => boolean;
  onMove: (item: T, to: K) => void;
  ariaLabel: string;
}) {
  const [dragging, setDragging] = useState<T | null>(null);
  const [over, setOver] = useState<K | null>(null);
  const groups = groupIntoColumns(items, columns.map((column) => column.key), columnOf);
  const accepts = (key: K) => dragging !== null && columnOf(dragging) !== key && (canMove?.(dragging, key) ?? true);

  function end() {
    setDragging(null);
    setOver(null);
  }

  return (
    <div role="list" aria-label={ariaLabel} className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
      {columns.map((column) => {
        const cards = groups[column.key];
        const target = accepts(column.key);
        return (
          <section
            key={column.key}
            role="listitem"
            aria-label={`${column.label}（${cards.length}）`}
            onDragOver={(event) => {
              if (!target) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              if (over !== column.key) setOver(column.key);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver((current) => (current === column.key ? null : current));
            }}
            onDrop={(event) => {
              if (!target || !dragging) return;
              event.preventDefault();
              event.stopPropagation();
              onMove(dragging, column.key);
              end();
            }}
            className={`flex min-w-[min(260px,85vw)] flex-1 basis-0 snap-start flex-col rounded-2xl border bg-[var(--surface-inset)] transition-colors ${
              over === column.key
                ? "border-[var(--brand-accent)]/60 bg-[var(--brand-accent-tint)]"
                : target
                  ? "border-dashed border-[var(--border-strong)]"
                  : "border-transparent"
            }`}
          >
            <header className="flex items-center justify-between px-3 pb-2 pt-3">
              <h2 className="text-sm font-medium text-[var(--foreground)]">{column.label}</h2>
              <span className="rounded-full bg-[var(--card)] px-2 py-0.5 text-xs tabular-nums text-[var(--text-secondary)]">{cards.length}</span>
            </header>
            <ul className="flex max-h-[70vh] min-h-24 flex-col gap-2 overflow-y-auto px-2 pb-2">
              {cards.length === 0 ? (
                <li className="rounded-xl border border-dashed border-[var(--border-strong)] px-3 py-6 text-center text-xs text-[var(--text-faint)]">
                  {column.empty ?? "暂无"}
                </li>
              ) : (
                cards.map((item) => (
                  <li
                    key={getId(item)}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", getId(item));
                      setDragging(item);
                    }}
                    onDragEnd={end}
                    className={`cursor-grab rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 shadow-[0_1px_2px_rgba(0,0,0,.03)] active:cursor-grabbing ${
                      dragging !== null && getId(dragging) === getId(item) ? "opacity-50" : ""
                    }`}
                  >
                    {renderCard(item)}
                  </li>
                ))
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
