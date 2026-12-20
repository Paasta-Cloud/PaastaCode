"use client";

import * as React from "react";
import {
  File,
  FileCode,
  FileCog,
  FileImage,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type IconComponent = React.ComponentType<{
  className?: string;
  style?: React.CSSProperties;
}>;

export type FileTreeElement = {
  id: string;
  name: string;
  type?: "folder" | "file";
  children?: FileTreeElement[];
  icon?: IconComponent;
  highlight?: boolean;
  defaultOpen?: boolean;
};

type HighlightBounds = {
  top: number;
  left: number;
  width: number;
  height: number;
};

type FileTreeCtx = {
  highlightColor: string;
  indentSize: number;
  showIcons: boolean;
  showGuides: boolean;
  rowPadding: number;
  fontSize: number;
  iconSize: number;
  selectedId: string | null;
  reduce: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  highlightBounds: HighlightBounds | null;
  setHighlightBounds: React.Dispatch<
    React.SetStateAction<HighlightBounds | null>
  >;
  openIds: Set<string>;
  toggle: (id: string) => void;
  select: (node: FileTreeElement) => void;
};

const FileTreeContext = React.createContext<FileTreeCtx | null>(null);

function useFileTree() {
  const context = React.useContext(FileTreeContext);
  if (!context) {
    throw new Error("File tree parts must be used within <FileTree />");
  }
  return context;
}

type FolderCtx = {
  isOpen: boolean;
  toggle: () => void;
};

const FolderContext = React.createContext<FolderCtx | null>(null);

function useFolder() {
  const context = React.useContext(FolderContext);
  if (!context) {
    throw new Error("Folder parts must be used within a folder node");
  }
  return context;
}

const EXT_ICONS: Record<string, IconComponent> = {
  tsx: FileCode,
  ts: FileCode,
  jsx: FileCode,
  js: FileCode,
  json: FileJson,
  md: FileText,
  mdx: FileText,
  png: FileImage,
  jpg: FileImage,
  jpeg: FileImage,
  svg: FileImage,
  webp: FileImage,
  config: FileCog,
  toml: FileCog,
  yaml: FileCog,
  yml: FileCog,
  env: FileCog,
};

function resolveFileIcon(
  name: string,
  custom?: IconComponent,
): IconComponent {
  if (custom) return custom;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_ICONS[ext] ?? File;
}

function highlightStyle(color: string, active?: boolean) {
  if (!active) return undefined;
  return { color: `color-mix(in oklab, ${color} 62%, var(--foreground))` };
}

function FileTreeHoverHighlight({ className }: { className?: string }) {
  const { highlightBounds, reduce } = useFileTree();

  return (
    <AnimatePresence>
      {highlightBounds ? (
        <motion.div
          aria-hidden="true"
          className={className}
          initial={{ opacity: 0 }}
          animate={{
            opacity: 1,
            top: highlightBounds.top,
            left: highlightBounds.left,
            width: highlightBounds.width,
            height: highlightBounds.height,
          }}
          exit={{ opacity: 0 }}
          transition={
            reduce
              ? { duration: 0 }
              : { type: "spring", stiffness: 500, damping: 40 }
          }
          style={{ position: "absolute", pointerEvents: "none", zIndex: 0 }}
        />
      ) : null}
    </AnimatePresence>
  );
}

function useHighlightTarget() {
  const { containerRef, setHighlightBounds } = useFileTree();
  const ref = React.useRef<HTMLDivElement>(null);

  const onMouseEnter = React.useCallback(() => {
    const element = ref.current;
    const container = containerRef.current;
    if (!element || !container) return;

    const containerRect = container.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();

    setHighlightBounds({
      top: elementRect.top - containerRect.top,
      left: elementRect.left - containerRect.left,
      width: elementRect.width,
      height: elementRect.height,
    });
  }, [containerRef, setHighlightBounds]);

  return { ref, onMouseEnter };
}

function FolderIcon({
  closeIcon,
  openIcon,
}: {
  closeIcon: React.ReactNode;
  openIcon: React.ReactNode;
}) {
  const { isOpen } = useFolder();
  const { reduce } = useFileTree();

  return (
    <span className="relative inline-flex size-[1.125rem] shrink-0">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={isOpen ? "open" : "close"}
          className="inline-flex"
          initial={reduce ? false : { scale: 0.5, opacity: 0, rotate: -15 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          exit={
            reduce
              ? { opacity: 0 }
              : { scale: 0.5, opacity: 0, rotate: 15 }
          }
          transition={
            reduce
              ? { duration: 0 }
              : { type: "spring", stiffness: 500, damping: 30, mass: 0.8 }
          }
        >
          {isOpen ? openIcon : closeIcon}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function FolderContent({ children }: { children: React.ReactNode }) {
  const { isOpen } = useFolder();
  const { reduce } = useFileTree();

  return (
    <AnimatePresence initial={false}>
      {isOpen ? (
        <motion.div
          initial={reduce ? false : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={
            reduce
              ? { duration: 0 }
              : { type: "spring", stiffness: 500, damping: 40 }
          }
          style={{ overflow: "hidden" }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function FileTreeFile({ node }: { node: FileTreeElement }) {
  const {
    highlightColor,
    iconSize,
    rowPadding,
    fontSize,
    showIcons,
    selectedId,
    select,
  } = useFileTree();
  const Icon = resolveFileIcon(node.name, node.icon);
  const highlightTarget = useHighlightTarget();
  const isSelected = selectedId === node.id;

  return (
    <div
      ref={highlightTarget.ref}
      className="relative z-10"
      onMouseEnter={highlightTarget.onMouseEnter}
    >
      <button
        type="button"
        onClick={() => select(node)}
        aria-pressed={isSelected}
        className="w-full rounded-lg text-start outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-muted-foreground"
      >
        <div
          className="pointer-events-none flex items-center gap-2"
          style={{
            padding: rowPadding,
            fontSize,
            borderRadius: 8,
            backgroundColor: isSelected
              ? `color-mix(in oklab, ${highlightColor} 16%, transparent)`
              : undefined,
            ...highlightStyle(highlightColor, node.highlight),
          }}
        >
          {showIcons ? (
            <span
              className="inline-flex shrink-0 text-muted-foreground"
              style={highlightStyle(highlightColor, node.highlight)}
            >
              <Icon style={{ width: iconSize, height: iconSize }} />
            </span>
          ) : null}
          <span className="min-w-0 truncate">{node.name}</span>
        </div>
      </button>
    </div>
  );
}

function FileTreeFolder({ node }: { node: FileTreeElement }) {
  const {
    fontSize,
    iconSize,
    highlightColor,
    indentSize,
    openIds,
    rowPadding,
    showGuides,
    showIcons,
    toggle,
  } = useFileTree();
  const highlightTarget = useHighlightTarget();
  const isOpen = openIds.has(node.id);
  const toggleNode = React.useCallback(() => toggle(node.id), [node.id, toggle]);

  return (
    <FolderContext.Provider value={{ isOpen, toggle: toggleNode }}>
      <div data-value={node.id} className="relative z-10">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={toggleNode}
          className="w-full rounded-lg text-start outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-muted-foreground"
        >
          <div
            ref={highlightTarget.ref}
            onMouseEnter={highlightTarget.onMouseEnter}
          >
            <div
              className="pointer-events-none flex items-center gap-2"
              style={{
                padding: rowPadding,
                fontSize,
                borderRadius: 8,
                ...highlightStyle(highlightColor, node.highlight),
              }}
            >
              {showIcons ? (
                <span
                  className="inline-flex shrink-0 text-muted-foreground"
                  style={highlightStyle(highlightColor, node.highlight)}
                >
                  <FolderIcon
                    closeIcon={<Folder style={{ width: iconSize, height: iconSize }} />}
                    openIcon={<FolderOpen style={{ width: iconSize, height: iconSize }} />}
                  />
                </span>
              ) : null}
              <span className="min-w-0 truncate">{node.name}</span>
            </div>
          </div>
        </button>
        <div
          className={cn(
            "relative ms-6",
            showGuides &&
              "before:absolute before:inset-y-0 before:-start-2 before:w-px before:bg-border",
          )}
          style={{ marginInlineStart: indentSize }}
        >
          <FolderContent>
            {(node.children ?? []).map((child) => (
              <FileTreeNode key={child.id} node={child} />
            ))}
          </FolderContent>
        </div>
      </div>
    </FolderContext.Provider>
  );
}

function FileTreeNode({ node }: { node: FileTreeElement }) {
  if (node.type === "folder") {
    return <FileTreeFolder node={node} />;
  }
  return <FileTreeFile node={node} />;
}

export type FileTreeProps = {
  elements: FileTreeElement[];
  className?: string;
  highlightColor?: string;
  indentSize?: number;
  rowPadding?: number;
  corner?: number;
  size?: "sm" | "md" | "lg";
  showIcons?: boolean;
  showGuides?: boolean;
  defaultOpenIds?: string[];
  selectedId?: string;
  defaultSelectedId?: string;
  onSelect?: (node: FileTreeElement) => void;
  surfaceColor?: string;
  textColor?: string;
  autoPreview?: boolean;
};

const NO_OPEN_IDS: string[] = [];

const SIZES = {
  sm: { fontSize: 13, iconSize: 16 },
  md: { fontSize: 14, iconSize: 18 },
  lg: { fontSize: 15, iconSize: 20 },
} as const;

export function FileTree({
  elements,
  className,
  highlightColor = "#22c55e",
  indentSize = 24,
  rowPadding = 8,
  corner = 12,
  size = "md",
  showIcons = true,
  showGuides = true,
  defaultOpenIds = NO_OPEN_IDS,
  selectedId: controlledSelectedId,
  defaultSelectedId,
  onSelect,
  surfaceColor,
  textColor,
  autoPreview = false,
}: FileTreeProps) {
  const reduce = Boolean(useReducedMotion());
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [highlightBounds, setHighlightBounds] =
    React.useState<HighlightBounds | null>(null);
  const [pickedId, setPickedId] = React.useState<string | null>(
    defaultSelectedId ?? null,
  );
  const selectedId =
    controlledSelectedId !== undefined ? controlledSelectedId : pickedId;
  const metrics = SIZES[size] ?? SIZES.md;

  const [openIds, setOpenIds] = React.useState<Set<string>>(() => {
    const next = new Set(defaultOpenIds);
    const walk = (nodes: FileTreeElement[]) => {
      for (const node of nodes) {
        if (node.type === "folder" && node.defaultOpen) next.add(node.id);
        if (node.children) walk(node.children);
      }
    };
    walk(elements);
    return next;
  });
  const toggle = React.useCallback((id: string) => {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const select = React.useCallback(
    (node: FileTreeElement) => {
      if (controlledSelectedId === undefined) setPickedId(node.id);
      onSelect?.(node);
    },
    [controlledSelectedId, onSelect],
  );

  const folderIds = React.useMemo(() => {
    const ids: string[] = [];
    const walk = (nodes: FileTreeElement[]) => {
      for (const node of nodes) {
        if (node.type === "folder") ids.push(node.id);
        if (node.children) walk(node.children);
      }
    };
    walk(elements);
    return ids;
  }, [elements]);

  const touched = React.useRef(false);
  React.useEffect(() => {
    if (!autoPreview || folderIds.length === 0) return undefined;
    let alive = true;
    let timer = 0;
    let step = 0;
    const seq = [...folderIds.slice(0, 2), ...folderIds.slice(0, 2)];
    const at = (ms: number, fn: () => void) => {
      timer = window.setTimeout(() => {
        if (alive) fn();
      }, ms);
    };
    const tick = () => {
      if (touched.current) return;
      toggle(seq[step % seq.length]);
      step += 1;
      at(1500, tick);
    };
    at(600, tick);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [autoPreview, folderIds, toggle]);

  return (
    <FileTreeContext.Provider
      value={{
        highlightColor,
        indentSize,
        showIcons,
        showGuides,
        rowPadding,
        fontSize: metrics.fontSize,
        iconSize: metrics.iconSize,
        selectedId,
        reduce,
        containerRef,
        highlightBounds,
        setHighlightBounds,
        openIds,
        toggle,
        select,
      }}
    >
      <div
        className={cn(
          "overflow-hidden border border-border bg-accent",
          className,
        )}
        style={{
          borderRadius: corner,
          ...(surfaceColor ? { backgroundColor: surfaceColor } : {}),
          ...(textColor ? { color: textColor } : {}),
        }}
        onPointerDown={() => {
          touched.current = true;
        }}
        onKeyDown={() => {
          touched.current = true;
        }}
      >
        <div
          ref={containerRef}
          className="relative isolate w-full p-2"
          onMouseLeave={() => setHighlightBounds(null)}
        >
          <FileTreeHoverHighlight className="rounded-lg border border-border bg-foreground/10" />
          {elements.map((node) => (
            <FileTreeNode key={node.id} node={node} />
          ))}
        </div>
      </div>
    </FileTreeContext.Provider>
  );
}

export default FileTree;
