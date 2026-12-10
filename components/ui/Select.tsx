import React, { useState, useRef, useEffect, useMemo } from "react";
import { ChevronDown, Search, Check } from "lucide-react";

export interface SelectOption {
  value: string | number;
  label: string;
}

interface SelectProps {
  value: string | number;
  onChange: (value: string | number) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  searchable?: boolean;
}

export default function Select({
  value,
  onChange,
  options,
  placeholder = "Selecione...",
  disabled = false,
  className = "",
  style = {},
  searchable = false,
}: SelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedOption = options.find((opt) => String(opt.value) === String(value));

  const filteredOptions = useMemo(() => {
    if (!searchable || !searchQuery.trim()) return options;
    const lowerQuery = searchQuery.toLowerCase();
    return options.filter((opt) => opt.label.toLowerCase().includes(lowerQuery));
  }, [options, searchable, searchQuery]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setSearchQuery("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  useEffect(() => {
    if (isOpen && searchable && searchInputRef.current) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen, searchable]);

  return (
    <div
      className={`relative flex items-center justify-between text-left focus:outline-none ${
        disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
      } ${className}`}
      ref={containerRef}
      style={style}
      onClick={() => !disabled && setIsOpen(!isOpen)}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={(e) => {
        if (!disabled && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          setIsOpen(!isOpen);
        }
      }}
    >
      <span
        className={`truncate pr-2 text-[14px] tracking-[-0.01em] ${
          selectedOption ? "text-[#F5F5F7] font-semibold" : "text-[#8E8E93] font-normal"
        }`}
      >
        {selectedOption ? selectedOption.label : placeholder}
      </span>
      <ChevronDown
        size={16}
        strokeWidth={2}
        className={`shrink-0 transition-transform duration-200 ${
          isOpen ? "rotate-180 text-[var(--gm-primary)]" : "text-[#8E8E93]"
        }`}
      />

      {isOpen && (
        <div
          className="absolute z-[999999] top-[calc(100%+8px)] left-0 w-full max-h-80 overflow-hidden flex flex-col rounded-[16px] bg-[#1C1C1E]/95 backdrop-blur-2xl border border-white/[0.12] shadow-[0_20px_50px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.10)]"
          style={{ padding: 0 }}
          onClick={(e) => e.stopPropagation()}
        >
          {searchable && (
            <div className="p-2.5 border-b border-white/[0.08] shrink-0 bg-white/[0.02]">
              <div className="relative">
                <Search
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8E8E93]"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  className="w-full h-9 bg-white/[0.06] border border-white/[0.09] rounded-[11px] pl-9 pr-3 text-[13.5px] text-[#F5F5F7] placeholder-[#8E8E93] focus:outline-none focus:border-[var(--gm-primary)] transition-colors"
                  placeholder="Buscar..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                />
              </div>
            </div>
          )}
          <div className="overflow-y-auto custom-scrollbar flex-1 max-h-60 p-1.5 space-y-0.5">
            {filteredOptions.length === 0 ? (
              <div className="p-4 text-[13px] text-[#8E8E93] text-center font-medium">
                Nenhum resultado encontrado
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = String(value) === String(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`w-full text-left px-3 py-2.5 rounded-[10px] text-[13.5px] tracking-[-0.01em] transition-colors flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? "bg-[var(--gm-primary)]/16 text-[#F5F5F7] font-semibold"
                        : "text-[#EBEBF0] hover:bg-white/[0.07] font-normal"
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(opt.value);
                      setIsOpen(false);
                      setSearchQuery("");
                    }}
                  >
                    <span className="truncate pr-2">{opt.label}</span>
                    {isSelected && (
                      <Check
                        size={15}
                        strokeWidth={2.5}
                        className="text-[var(--gm-primary)] shrink-0 ml-2"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
