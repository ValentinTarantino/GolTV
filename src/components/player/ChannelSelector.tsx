"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Radio } from "lucide-react";
import type { Channel } from "@/lib/types";
import { useLanguage } from "@/contexts/LanguageContext";

interface ChannelSelectorProps {
  channels: Channel[];
  activeChannelId: string;
  onChannelChange: (channel: Channel) => void;
}

export default function ChannelSelector({
  channels,
  activeChannelId,
  onChannelChange,
}: ChannelSelectorProps) {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const { topLevel, childrenByParent } = useMemo(() => {
    const top: Channel[] = [];
    const children = new Map<string, Channel[]>();
    for (const channel of channels) {
      if (channel.parentId) {
        const list = children.get(channel.parentId) ?? [];
        list.push(channel);
        children.set(channel.parentId, list);
      } else {
        top.push(channel);
      }
    }
    return { topLevel: top, childrenByParent: children };
  }, [channels]);

  // Auto-expand the parent when one of its alternates is the active channel
  // (e.g. after a reload that restores the previous selection).
  useEffect(() => {
    const parentId = channels.find((c) => c.id === activeChannelId)?.parentId;
    if (parentId) {
      setExpanded((prev) =>
        prev.has(parentId) ? prev : new Set(prev).add(parentId)
      );
    }
  }, [activeChannelId, channels]);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const baseButton =
    "px-4 py-2 text-xs sm:text-sm font-black uppercase tracking-wide border-2 transition-all";
  const activeButton = "bg-accent-primary text-black border-black shadow-btn";
  const idleButton =
    "bg-bg-elevated text-white border-white/40 hover:border-white hover:bg-bg-card-hover";

  return (
    <div className="bg-bg-card border-4 border-white shadow-brutal-sm p-4" id="channel-selector">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-text-primary">
        <Radio size={14} className="text-accent-primary" />
        {t.player.availableChannels}
      </h3>
      {topLevel.length === 0 ? (
        <p className="text-sm text-text-muted">{t.player.noChannels}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {topLevel.map((channel) => {
              const kids = childrenByParent.get(channel.id) ?? [];
              const isActive = channel.id === activeChannelId;
              const open = expanded.has(channel.id);
              const kidActive = kids.some((kid) => kid.id === activeChannelId);
              return (
                <div key={channel.id} className="flex items-stretch">
                  <button
                    onClick={() => onChannelChange(channel)}
                    className={`${baseButton} ${isActive ? activeButton : idleButton}`}
                    id={`channel-${channel.id}`}
                  >
                    {channel.name}
                  </button>
                  {kids.length > 0 && (
                    <button
                      onClick={() => toggle(channel.id)}
                      aria-label="more options"
                      aria-expanded={open}
                      className={`flex min-w-12 items-center justify-center border-2 border-l-0 px-3 transition-colors ${
                        kidActive || open
                          ? "border-black bg-accent-primary text-black"
                          : "border-white/40 bg-bg-elevated text-white hover:border-white hover:bg-bg-card-hover"
                      }`}
                      id={`channel-${channel.id}-more`}
                    >
                      {open ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {topLevel.map((channel) => {
            const kids = childrenByParent.get(channel.id) ?? [];
            if (kids.length === 0 || !expanded.has(channel.id)) return null;
            return (
              <div key={`${channel.id}-options`} className="mt-3">
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-text-muted">
                  {channel.name}
                </p>
                <div className="flex flex-wrap gap-2 border-l-4 border-accent-primary/60 pl-3">
                  {kids.map((kid, index) => {
                    const kidIsActive = kid.id === activeChannelId;
                    return (
                      <button
                        key={kid.id}
                        onClick={() => onChannelChange(kid)}
                        title={kid.name}
                        className={`px-4 py-2 text-xs sm:text-sm font-black uppercase tracking-wide border-2 transition-all ${
                          kidIsActive
                            ? "bg-accent-primary text-black border-black shadow-btn"
                            : "bg-bg-elevated text-white border-white/40 hover:border-white hover:bg-bg-card-hover"
                        }`}
                        id={`channel-${kid.id}`}
                      >
                        {t.player.channelOption} {index + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
