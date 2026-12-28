import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, GripVertical, Move, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export interface AdminDashboardCardItem {
  id: string;
  onClick: () => void;
  className?: string;
  content: React.ReactNode;
}

interface AdminSortableCardsGridProps {
  cards: AdminDashboardCardItem[];
  onOrderChange: (nextOrder: string[]) => void;
  onResetOrder: () => void;
  hasCustomOrder: boolean;
}

const LONG_PRESS_MS = 420;
const MOVE_CANCEL_PX = 10;

export const AdminSortableCardsGrid: React.FC<AdminSortableCardsGridProps> = ({
  cards,
  onOrderChange,
  onResetOrder,
  hasCustomOrder,
}) => {
  const { tr } = useLanguage();
  const [editMode, setEditMode] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);

  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const editModeRef = useRef(editMode);
  editModeRef.current = editMode;

  const holdTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ id: string; x: number; y: number; pointerId: number } | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const overIdRef = useRef<string | null>(null);
  const justDraggedRef = useRef(false);
  const autoScrollRafRef = useRef<number | null>(null);
  const lastClientYRef = useRef(0);

  const stopAutoScroll = () => {
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  };

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const startAutoScroll = () => {
    if (autoScrollRafRef.current !== null) return;
    const step = () => {
      if (!draggingIdRef.current) {
        autoScrollRafRef.current = null;
        return;
      }
      const y = lastClientYRef.current;
      const vh = window.innerHeight;
      const edge = 85;
      if (y < edge) {
        window.scrollBy(0, -Math.ceil(((edge - y) / edge) * 14));
      } else if (y > vh - edge) {
        window.scrollBy(0, Math.ceil(((y - (vh - edge)) / edge) * 14));
      }
      autoScrollRafRef.current = window.requestAnimationFrame(step);
    };
    autoScrollRafRef.current = window.requestAnimationFrame(step);
  };

  const commitReorder = (fromId: string, toId: string) => {
    if (!fromId || !toId || fromId === toId) return;
    const ids = cardsRef.current.map((c) => c.id);
    const fromIdx = ids.indexOf(fromId);
    const toIdx = ids.indexOf(toId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...ids];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onOrderChange(next);
  };

  const moveByOffset = (id: string, delta: -1 | 1) => {
    const ids = cardsRef.current.map((c) => c.id);
    const idx = ids.indexOf(id);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= ids.length) return;
    const next = [...ids];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    onOrderChange(next);
  };

  const beginDrag = (id: string, x: number, y: number) => {
    draggingIdRef.current = id;
    overIdRef.current = id;
    justDraggedRef.current = true;
    lastClientYRef.current = y;
    setDraggingId(id);
    setOverId(id);
    setDragPos({ x, y });
    setEditMode(true);
    try {
      navigator.vibrate?.(35);
    } catch {
      // ignore
    }
    startAutoScroll();
  };

  const finishDrag = () => {
    clearHoldTimer();
    stopAutoScroll();
    const fromId = draggingIdRef.current;
    const toId = overIdRef.current;
    if (fromId && toId && fromId !== toId) {
      commitReorder(fromId, toId);
    }
    draggingIdRef.current = null;
    overIdRef.current = null;
    pointerStartRef.current = null;
    setDraggingId(null);
    setOverId(null);
    setDragPos(null);
    // Keep click suppressed for a brief tick after pointerup so dropped card doesn't accidentally open
    window.setTimeout(() => {
      justDraggedRef.current = false;
    }, 120);
  };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const start = pointerStartRef.current;
      if (!start || e.pointerId !== start.pointerId) return;

      if (!draggingIdRef.current) {
        const dx = Math.abs(e.clientX - start.x);
        const dy = Math.abs(e.clientY - start.y);
        if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
          // User is scrolling the page rather than holding to drag
          clearHoldTimer();
          pointerStartRef.current = null;
        }
        return;
      }

      e.preventDefault();
      lastClientYRef.current = e.clientY;
      setDragPos({ x: e.clientX, y: e.clientY });

      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const targetCard = el?.closest?.('[data-admin-card-id]') as HTMLElement | null;
      const targetId = targetCard?.getAttribute('data-admin-card-id') || null;
      if (targetId && targetId !== overIdRef.current) {
        overIdRef.current = targetId;
        setOverId(targetId);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const start = pointerStartRef.current;
      if (!start || e.pointerId !== start.pointerId) return;
      if (draggingIdRef.current) {
        finishDrag();
      } else {
        clearHoldTimer();
        pointerStartRef.current = null;
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      clearHoldTimer();
      stopAutoScroll();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCardPointerDown = (id: string, e: React.PointerEvent, immediate = false) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointerStartRef.current = { id, x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    clearHoldTimer();
    if (immediate) {
      e.preventDefault();
      e.stopPropagation();
      beginDrag(id, e.clientX, e.clientY);
      return;
    }
    holdTimerRef.current = window.setTimeout(() => {
      beginDrag(id, e.clientX, e.clientY);
    }, LONG_PRESS_MS);
  };

  const draggingCard = draggingId ? cards.find((c) => c.id === draggingId) || null : null;

  return (
    <div className="space-y-3">
      {/* Reorder toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <p className="text-xs text-[#54656F] font-medium">
          {editMode
            ? tr(
                'যেকোনো কার্ড ধরে টেনে উপরে-নিচে বসান অথবা ↑ ↓ বাটনে চাপ দিন।',
                'Drag any card to rearrange, or tap ↑ ↓ buttons.'
              )
            : tr(
                'টিপস: যেকোনো অপশন চেপে ধরে রেখে (Hold) ড্র্যাগ করে সাজাতে পারবেন।',
                'Tip: Press & hold any card to drag and reorder.'
              )}
        </p>

        <div className="flex items-center gap-2 shrink-0">
          {hasCustomOrder && (
            <button
              type="button"
              onClick={onResetOrder}
              className="min-h-[34px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#54656F] text-xs font-bold flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {tr('ডিফল্ট', 'Reset')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            className={`min-h-[34px] px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
              editMode
                ? 'bg-[#075E54] text-white shadow-sm'
                : 'bg-white border border-slate-200 text-[#075E54] hover:border-[#128C7E]'
            }`}
          >
            {editMode ? <Check className="w-3.5 h-3.5" /> : <Move className="w-3.5 h-3.5" />}
            {editMode ? tr('সাজানো সম্পন্ন', 'Done') : tr('অপশন সাজান', 'Reorder')}
          </button>
        </div>
      </div>

      {/* Sortable Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 select-none">
        {cards.map((card, idx) => {
          const isDragging = draggingId === card.id;
          const isOver = overId === card.id && draggingId !== null && draggingId !== card.id;

          return (
            <div
              key={card.id}
              data-admin-card-id={card.id}
              onPointerDown={(e) => {
                // Ignore if user pressed the explicit up/down/handle buttons
                if ((e.target as HTMLElement)?.closest?.('[data-reorder-control]')) return;
                handleCardPointerDown(card.id, e, false);
              }}
              onContextMenu={(e) => {
                if (editMode || draggingId) e.preventDefault();
              }}
              className={`relative rounded-3xl transition-all duration-150 ${
                isDragging
                  ? 'opacity-40 scale-[0.98] ring-2 ring-[#075E54]'
                  : isOver
                  ? 'ring-2 ring-dashed ring-[#075E54] bg-emerald-50/40 scale-[1.01]'
                  : editMode
                  ? 'ring-1 ring-dashed ring-[#128C7E]/60'
                  : ''
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (justDraggedRef.current || draggingIdRef.current) return;
                  if (editModeRef.current) return;
                  card.onClick();
                }}
                className={`${
                  card.className ||
                  'bg-white hover:bg-[#F6F8F7] border border-slate-200'
                } relative w-full h-full rounded-3xl p-6 sm:p-7 text-left transition-all flex items-center gap-5 ${
                  editMode ? 'pr-20 cursor-grab active:cursor-grabbing' : 'active:scale-[0.99]'
                }`}
              >
                {card.content}
              </button>

              {editMode && (
                <div
                  data-reorder-control="true"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 flex flex-col items-center gap-1 z-10"
                >
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveByOffset(card.id, -1)}
                    aria-label={tr('উপরে নিন', 'Move up')}
                    className="w-8 h-7 rounded-lg bg-slate-100 hover:bg-emerald-100 text-[#075E54] flex items-center justify-center disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <div
                    onPointerDown={(e) => handleCardPointerDown(card.id, e, true)}
                    style={{ touchAction: 'none' }}
                    title={tr('ধরে টেনে সরান', 'Drag to reorder')}
                    className="w-8 h-8 rounded-lg bg-[#075E54] text-white flex items-center justify-center cursor-grab active:cursor-grabbing shadow-sm"
                  >
                    <GripVertical className="w-4 h-4" />
                  </div>
                  <button
                    type="button"
                    disabled={idx === cards.length - 1}
                    onClick={() => moveByOffset(card.id, 1)}
                    aria-label={tr('নিচে নিন', 'Move down')}
                    className="w-8 h-7 rounded-lg bg-slate-100 hover:bg-emerald-100 text-[#075E54] flex items-center justify-center disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Floating ghost card while dragging */}
      {draggingCard && dragPos && (
        <div
          style={{
            left: dragPos.x,
            top: dragPos.y,
            transform: 'translate(-50%, -50%) scale(1.03)',
          }}
          className="fixed z-50 w-[min(90vw,360px)] pointer-events-none opacity-95 rounded-3xl shadow-2xl ring-2 ring-[#075E54] bg-white p-5 flex items-center gap-4"
        >
          {draggingCard.content}
        </div>
      )}
    </div>
  );
};
