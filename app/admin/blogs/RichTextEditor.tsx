"use client";

import React, { useRef, useEffect, useState, useCallback } from "react";
import {
  Undo,
  Redo,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Link as LinkIcon,
  Unlink,
  Code,
  ChevronDown,
  ImagePlus,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Trash2,
  Loader2,
  X,
} from "lucide-react";
import {
  BLOG_IMAGE_MAX_SIZE,
  isBlogImageContentType,
} from "@/src/lib/blogs/image-upload";
import { getImageUrl } from "@/src/lib/blogs/images";

type ImageAlignment = "left" | "center" | "right";

interface UploadResponse {
  data: {
    uploadUrl: string;
    fields: Record<string, string>;
    key: string;
  };
}

interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

function getAlignmentFromImage(img: HTMLImageElement): ImageAlignment {
  const dataAlign = img.getAttribute("data-align");
  if (dataAlign === "left" || dataAlign === "center" || dataAlign === "right") {
    return dataAlign;
  }
  const ml = img.style.marginLeft;
  const mr = img.style.marginRight;
  if (ml === "auto" && mr === "auto") return "center";
  if (ml === "auto" && (mr === "0px" || mr === "0")) return "right";
  return "left";
}

function getWidthFromImage(img: HTMLImageElement): string {
  const w = img.style.width;
  if (w && w.endsWith("%")) return w;
  return "100%";
}

function applyImageStyles(
  img: HTMLImageElement,
  align: ImageAlignment,
  width: string,
) {
  img.style.display = "block";
  img.style.maxWidth = "100%";
  img.style.height = "auto";
  img.style.width = width;
  img.style.marginTop = "1rem";
  img.style.marginBottom = "1rem";

  if (align === "left") {
    img.style.marginLeft = "0";
    img.style.marginRight = "auto";
  } else if (align === "right") {
    img.style.marginLeft = "auto";
    img.style.marginRight = "0";
  } else {
    img.style.marginLeft = "auto";
    img.style.marginRight = "auto";
  }

  img.setAttribute("data-align", align);
}

async function uploadEditorImage(file: File): Promise<string> {
  if (!isBlogImageContentType(file.type)) {
    throw new Error("Only JPG, PNG, and WebP images are allowed");
  }
  if (file.size > BLOG_IMAGE_MAX_SIZE) {
    throw new Error("Image must be 5MB or smaller");
  }

  const fileName =
    file.name || `image.${file.type.split("/")[1] || "png"}`;

  const presignResponse = await fetch("/api/blogs/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName,
      contentType: file.type,
      size: file.size,
    }),
  });

  const uploadDetails = (await presignResponse.json()) as Partial<UploadResponse> & {
    error?: string;
  };

  if (!presignResponse.ok || !uploadDetails.data) {
    throw new Error(uploadDetails.error ?? "Unable to prepare image upload");
  }

  const uploadData = uploadDetails.data;
  const formData = new FormData();
  Object.entries(uploadData.fields).forEach(([key, val]) => {
    formData.append(key, val);
  });
  formData.append("file", file);

  const s3Response = await fetch(uploadData.uploadUrl, {
    method: "POST",
    body: formData,
  });

  if (!s3Response.ok) {
    throw new Error(`Image upload failed with status ${s3Response.status}`);
  }

  const imageUrl = getImageUrl(uploadData.key);
  if (!imageUrl) {
    throw new Error("Unable to resolve uploaded image URL");
  }

  return imageUrl;
}

export default function RichTextEditor({
  value,
  onChange,
  placeholder = "Write your content here...",
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const editorWrapperRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const [isHtmlMode, setIsHtmlMode] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<string>("p");
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [imageError, setImageError] = useState("");
  const [selectedImg, setSelectedImg] = useState<HTMLImageElement | null>(null);
  const [imgAlign, setImgAlign] = useState<ImageAlignment>("center");
  const [imgWidth, setImgWidth] = useState<string>("100%");
  const [overlayRect, setOverlayRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const isInternalChange = useRef(false);

  const updateOverlayRect = useCallback(() => {
    if (!selectedImg || !editorWrapperRef.current || !editorRef.current) {
      setOverlayRect(null);
      return;
    }
    if (!editorRef.current.contains(selectedImg)) {
      setSelectedImg(null);
      setOverlayRect(null);
      return;
    }
    const wrapperRect = editorWrapperRef.current.getBoundingClientRect();
    const imgRect = selectedImg.getBoundingClientRect();
    setOverlayRect({
      top: imgRect.top - wrapperRect.top,
      left: imgRect.left - wrapperRect.left,
      width: imgRect.width,
      height: imgRect.height,
    });
  }, [selectedImg]);

  useEffect(() => {
    updateOverlayRect();
    window.addEventListener("resize", updateOverlayRect);
    if (selectedImg && !selectedImg.complete) {
      selectedImg.addEventListener("load", updateOverlayRect, { once: true });
    }
    return () => {
      window.removeEventListener("resize", updateOverlayRect);
      if (selectedImg) {
        selectedImg.removeEventListener("load", updateOverlayRect);
      }
    };
  }, [updateOverlayRect, selectedImg, value, isHtmlMode]);

  useEffect(() => {
    if (editorRef.current && !isInternalChange.current) {
      if (editorRef.current.innerHTML !== value) {
        editorRef.current.innerHTML = value || "";
      }
    }
    isInternalChange.current = false;
  }, [value, isHtmlMode]);

  const handleInput = useCallback(() => {
    if (editorRef.current) {
      isInternalChange.current = true;
      const html = editorRef.current.innerHTML;
      onChange(html === "<br>" ? "" : html);
    }
    updateOverlayRect();
  }, [onChange, updateOverlayRect]);

  const saveSelection = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !editorRef.current) return;
    const range = selection.getRangeAt(0);
    if (editorRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  const insertImageElement = useCallback(
    (url: string, alt: string, explicitRange?: Range | null) => {
      if (!editorRef.current) return;

      const img = document.createElement("img");
      img.src = url;
      img.alt = alt;
      applyImageStyles(img, "center", "50%");

      const selection = window.getSelection();
      const targetRange = explicitRange ?? savedRangeRef.current;

      if (
        targetRange &&
        editorRef.current.contains(targetRange.commonAncestorContainer)
      ) {
        targetRange.deleteContents();
        targetRange.insertNode(img);

        const afterRange = document.createRange();
        afterRange.setStartAfter(img);
        afterRange.collapse(true);
        if (selection) {
          selection.removeAllRanges();
          selection.addRange(afterRange);
        }
        savedRangeRef.current = afterRange.cloneRange();
      } else {
        editorRef.current.appendChild(img);
        const p = document.createElement("p");
        p.appendChild(document.createElement("br"));
        editorRef.current.appendChild(p);
      }

      handleInput();
      setSelectedImg(img);
      setImgAlign("center");
      setImgWidth("50%");
    },
    [handleInput],
  );

  const handleImageFiles = useCallback(
    async (files: File[], explicitRange?: Range | null) => {
      const imageFiles = files.filter((f) => f.type.startsWith("image/"));
      if (imageFiles.length === 0) return;

      setImageError("");
      setIsUploadingImage(true);
      try {
        for (const file of imageFiles) {
          const url = await uploadEditorImage(file);
          const altText = file.name.replace(/\.[^/.]+$/, "") || "Blog image";
          insertImageElement(url, altText, explicitRange);
        }
      } catch (err) {
        setImageError(
          err instanceof Error ? err.message : "Failed to upload image",
        );
      } finally {
        setIsUploadingImage(false);
      }
    },
    [insertImageElement],
  );

  const handleToolbarImageClick = () => {
    if (isHtmlMode || isUploadingImage) return;
    saveSelection();
    fileInputRef.current?.click();
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (files.length > 0) {
      await handleImageFiles(files);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles = items
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);

    if (imageFiles.length > 0) {
      e.preventDefault();
      saveSelection();
      await handleImageFiles(imageFiles);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer?.types.includes("Files")) {
      e.preventDefault();
      if (!isDragOver) setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (files.length === 0) return;

    e.preventDefault();
    e.stopPropagation();

    let dropRange: Range | null = null;
    if (document.caretRangeFromPoint) {
      dropRange = document.caretRangeFromPoint(e.clientX, e.clientY);
    }

    await handleImageFiles(files, dropRange);
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    saveSelection();
    const target = e.target as HTMLElement;
    if (target.tagName === "IMG") {
      const img = target as HTMLImageElement;
      setSelectedImg(img);
      setImgAlign(getAlignmentFromImage(img));
      setImgWidth(getWidthFromImage(img));
    } else {
      setSelectedImg(null);
    }
  };

  const updateSelectedImage = (
    nextAlign: ImageAlignment,
    nextWidth: string,
  ) => {
    if (!selectedImg) return;
    applyImageStyles(selectedImg, nextAlign, nextWidth);
    setImgAlign(nextAlign);
    setImgWidth(nextWidth);
    handleInput();
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!selectedImg || !editorRef.current) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startWidth = selectedImg.getBoundingClientRect().width;
    const containerWidth = editorRef.current.clientWidth - 32; // account for padding

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!selectedImg || containerWidth <= 0) return;
      const deltaX = moveEvent.clientX - startX;
      const newPx = Math.max(80, Math.min(containerWidth, startWidth + deltaX));
      const pct = Math.max(
        15,
        Math.min(100, Math.round((newPx / containerWidth) * 100)),
      );
      const widthStr = `${pct}%`;
      applyImageStyles(selectedImg, imgAlign, widthStr);
      setImgWidth(widthStr);
      updateOverlayRect();
    };

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      handleInput();
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const handleRemoveSelectedImage = () => {
    if (!selectedImg) return;
    selectedImg.remove();
    setSelectedImg(null);
    setOverlayRect(null);
    handleInput();
  };

  const exec = (command: string, valueArg: string | null = null) => {
    if (isHtmlMode) return;
    if (editorRef.current) {
      editorRef.current.focus();
    }
    document.execCommand(command, false, valueArg ?? undefined);
    handleInput();
  };

  const handleFormatChange = (tag: string) => {
    setSelectedFormat(tag);
    if (tag === "p") {
      exec("formatBlock", "<p>");
    } else if (tag === "h1") {
      exec("formatBlock", "<h1>");
    } else if (tag === "h2") {
      exec("formatBlock", "<h2>");
    } else if (tag === "h3") {
      exec("formatBlock", "<h3>");
    } else if (tag === "h4") {
      exec("formatBlock", "<h4>");
    } else if (tag === "blockquote") {
      exec("formatBlock", "<blockquote>");
    } else if (tag === "pre") {
      exec("formatBlock", "<pre>");
    }
  };

  const handleAddLink = () => {
    const url = prompt("Enter link URL:", "https://");
    if (url) {
      exec("createLink", url);
    }
  };

  const handleTableAction = (action: string) => {
    if (isHtmlMode || !editorRef.current) return;
    editorRef.current.focus();

    if (action === "insert-2x2") {
      const tableHtml = `
        <table className="w-full border-collapse border border-gray-300 my-4 text-sm">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-gray-300 p-2 text-left font-semibold">Header 1</th>
              <th className="border border-gray-300 p-2 text-left font-semibold">Header 2</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-gray-300 p-2">Data 1</td>
              <td className="border border-gray-300 p-2">Data 2</td>
            </tr>
            <tr>
              <td className="border border-gray-300 p-2">Data 3</td>
              <td className="border border-gray-300 p-2">Data 4</td>
            </tr>
          </tbody>
        </table>
        <p><br></p>
      `;
      exec("insertHTML", tableHtml);
    } else if (action === "insert-3x3") {
      const tableHtml = `
        <table className="w-full border-collapse border border-gray-300 my-4 text-sm">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-gray-300 p-2 text-left font-semibold">Header 1</th>
              <th className="border border-gray-300 p-2 text-left font-semibold">Header 2</th>
              <th className="border border-gray-300 p-2 text-left font-semibold">Header 3</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-gray-300 p-2">Cell 1</td>
              <td className="border border-gray-300 p-2">Cell 2</td>
              <td className="border border-gray-300 p-2">Cell 3</td>
            </tr>
            <tr>
              <td className="border border-gray-300 p-2">Cell 4</td>
              <td className="border border-gray-300 p-2">Cell 5</td>
              <td className="border border-gray-300 p-2">Cell 6</td>
            </tr>
          </tbody>
        </table>
        <p><br></p>
      `;
      exec("insertHTML", tableHtml);
    } else if (action === "delete-table") {
      const selection = window.getSelection();
      if (!selection || !selection.anchorNode) return;
      let node: Node | null = selection.anchorNode;
      while (node && node !== editorRef.current) {
        if (node.nodeName === "TABLE") {
          (node as HTMLElement).remove();
          handleInput();
          break;
        }
        node = node.parentNode;
      }
    }
  };

  return (
    <div className="rounded-lg border border-gray-300 bg-white shadow-xs overflow-hidden">
      {/* Toolbar - Dark background matching attached image */}
      <div className="flex flex-wrap items-center gap-1.5 bg-gray-900 px-3 py-2 text-white border-b border-gray-800 select-none">
        {/* Undo & Redo */}
        <button
          type="button"
          onClick={() => exec("undo")}
          title="Undo"
          className="p-1.5 hover:bg-gray-800 rounded transition text-gray-300 hover:text-white"
        >
          <Undo className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => exec("redo")}
          title="Redo"
          className="p-1.5 hover:bg-gray-800 rounded transition text-gray-300 hover:text-white"
        >
          <Redo className="size-4" />
        </button>

        <div className="h-5 w-px bg-gray-700 mx-1" />

        {/* Text Formatting */}
        <button
          type="button"
          onClick={() => exec("bold")}
          title="Bold (Ctrl+B)"
          className="p-1.5 hover:bg-gray-800 rounded transition font-bold text-gray-300 hover:text-white"
        >
          <Bold className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => exec("italic")}
          title="Italic (Ctrl+I)"
          className="p-1.5 hover:bg-gray-800 rounded transition italic text-gray-300 hover:text-white"
        >
          <Italic className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => exec("underline")}
          title="Underline (Ctrl+U)"
          className="p-1.5 hover:bg-gray-800 rounded transition underline text-gray-300 hover:text-white"
        >
          <Underline className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => exec("strikeThrough")}
          title="Strikethrough"
          className="p-1.5 hover:bg-gray-800 rounded transition line-through text-gray-300 hover:text-white"
        >
          <Strikethrough className="size-4" />
        </button>

        <div className="h-5 w-px bg-gray-700 mx-1" />

        {/* Lists */}
        <button
          type="button"
          onClick={() => exec("insertUnorderedList")}
          title="Bullet List"
          className="p-1.5 hover:bg-gray-800 rounded transition text-gray-300 hover:text-white"
        >
          <List className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => exec("insertOrderedList")}
          title="Numbered List"
          className="p-1.5 hover:bg-gray-800 rounded transition text-gray-300 hover:text-white"
        >
          <ListOrdered className="size-4" />
        </button>

        <div className="h-5 w-px bg-gray-700 mx-1" />

        {/* Links */}
        <button
          type="button"
          onClick={handleAddLink}
          title="Insert Link"
          className="p-1.5 hover:bg-gray-800 rounded transition text-gray-300 hover:text-white"
        >
          <LinkIcon className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => exec("unlink")}
          title="Remove Link"
          className="p-1.5 hover:bg-gray-800 rounded transition text-gray-300 hover:text-white"
        >
          <Unlink className="size-4" />
        </button>

        <div className="h-5 w-px bg-gray-700 mx-1" />

        {/* Heading Dropdown */}
        <div className="relative inline-block">
          <select
            value={selectedFormat}
            onChange={(e) => handleFormatChange(e.target.value)}
            className="h-8 bg-gray-800 text-xs text-gray-200 border border-gray-700 rounded px-2 pr-6 appearance-none cursor-pointer focus:outline-none focus:border-red-500"
          >
            <option value="p">Paragraph</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
            <option value="h4">Heading 4</option>
            <option value="blockquote">Quote</option>
            <option value="pre">Code Block</option>
          </select>
          <ChevronDown className="size-3 text-gray-400 absolute right-1.5 top-2.5 pointer-events-none" />
        </div>

        {/* Table Dropdown */}
        <div className="relative inline-block">
          <select
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                handleTableAction(e.target.value);
                e.target.value = "";
              }
            }}
            className="h-8 bg-gray-800 text-xs text-gray-200 border border-gray-700 rounded px-2 pr-6 appearance-none cursor-pointer focus:outline-none focus:border-red-500"
          >
            <option value="" disabled>
              Table
            </option>
            <option value="insert-2x2">Insert 2x2 Table</option>
            <option value="insert-3x3">Insert 3x3 Table</option>
            <option value="delete-table">Delete Table</option>
          </select>
          <ChevronDown className="size-3 text-gray-400 absolute right-1.5 top-2.5 pointer-events-none" />
        </div>

        <div className="h-5 w-px bg-gray-700 mx-1" />

        {/* Insert Image */}
        <button
          type="button"
          onClick={handleToolbarImageClick}
          disabled={isHtmlMode || isUploadingImage}
          title="Insert Image (or paste / drag & drop)"
          className="p-1.5 hover:bg-gray-800 rounded transition text-gray-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1"
        >
          {isUploadingImage ? (
            <Loader2 className="size-4 animate-spin text-amber-400" />
          ) : (
            <ImagePlus className="size-4" />
          )}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={handleFileInputChange}
          className="hidden"
        />

        <div className="h-5 w-px bg-gray-700 mx-1" />

        {/* Toggle Raw HTML View */}
        <button
          type="button"
          onClick={() => {
            setSelectedImg(null);
            setOverlayRect(null);
            setIsHtmlMode(!isHtmlMode);
          }}
          title={isHtmlMode ? "Switch to Visual Editor" : "Switch to HTML Code"}
          className={`p-1.5 rounded transition text-xs flex items-center gap-1 font-mono ${
            isHtmlMode
              ? "bg-red-600 text-white"
              : "hover:bg-gray-800 text-gray-300 hover:text-white"
          }`}
        >
          <Code className="size-4" />
          <span>{isHtmlMode ? "Visual" : "HTML"}</span>
        </button>
      </div>

      {/* Contextual Image Controls Bar */}
      {!isHtmlMode && selectedImg && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-100 px-3 py-2 border-b border-gray-200 text-xs text-gray-700 select-none">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-gray-600">Align:</span>
            <div className="inline-flex rounded-md border border-gray-300 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => updateSelectedImage("left", imgWidth)}
                title="Align Left"
                className={`p-1.5 transition ${
                  imgAlign === "left"
                    ? "bg-red-600 text-white"
                    : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                <AlignLeft className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updateSelectedImage("center", imgWidth)}
                title="Align Center"
                className={`p-1.5 border-x border-gray-200 transition ${
                  imgAlign === "center"
                    ? "bg-red-600 text-white"
                    : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                <AlignCenter className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updateSelectedImage("right", imgWidth)}
                title="Align Right"
                className={`p-1.5 transition ${
                  imgAlign === "right"
                    ? "bg-red-600 text-white"
                    : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                <AlignRight className="size-3.5" />
              </button>
            </div>

            <div className="h-4 w-px bg-gray-300 mx-0.5" />

            <span className="font-semibold text-gray-600">Size:</span>
            <div className="inline-flex rounded-md border border-gray-300 bg-white overflow-hidden">
              {["25%", "50%", "75%", "100%"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => updateSelectedImage(imgAlign, preset)}
                  className={`px-2 py-1 font-medium transition border-r last:border-r-0 border-gray-200 ${
                    imgWidth === preset
                      ? "bg-red-600 text-white"
                      : "text-gray-700 hover:bg-gray-100"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-mono text-gray-500">
              ({imgWidth})
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRemoveSelectedImage}
              title="Remove Image"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 bg-white text-red-600 hover:bg-red-50 font-medium transition"
            >
              <Trash2 className="size-3.5" />
              <span>Remove</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedImg(null);
                setOverlayRect(null);
              }}
              title="Close image controls"
              className="p-1 rounded text-gray-500 hover:bg-gray-200 transition"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Upload status / Error banner */}
      {isUploadingImage && (
        <div className="flex items-center gap-2 bg-amber-50 border-b border-amber-200 px-3 py-1.5 text-xs font-medium text-amber-800">
          <Loader2 className="size-3.5 animate-spin" />
          <span>Uploading image to storage...</span>
        </div>
      )}
      {imageError && (
        <div className="flex items-center justify-between gap-2 bg-red-50 border-b border-red-200 px-3 py-1.5 text-xs font-medium text-red-700">
          <span>{imageError}</span>
          <button
            type="button"
            onClick={() => setImageError("")}
            className="text-red-500 hover:text-red-700"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Editor Content Area */}
      {isHtmlMode ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full min-h-[420px] p-4 font-mono text-sm bg-gray-950 text-gray-100 border-none outline-none leading-relaxed resize-y"
          placeholder="<h1>Title</h1><p>Write your raw HTML here...</p>"
        />
      ) : (
        <div
          ref={editorWrapperRef}
          className="relative"
        >
          <div
            ref={editorRef}
            contentEditable
            data-placeholder={placeholder}
            onInput={handleInput}
            onBlur={() => {
              saveSelection();
              handleInput();
            }}
            onClick={handleEditorClick}
            onKeyUp={saveSelection}
            onMouseUp={saveSelection}
            onScroll={updateOverlayRect}
            onPaste={handlePaste}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`w-full min-h-[420px] p-4 bg-white text-gray-900 outline-none leading-relaxed max-w-none resize-y overflow-auto border-none transition-colors
              ${isDragOver ? "ring-2 ring-inset ring-red-500 bg-red-50/30" : ""}
              [&_h1]:text-3xl [&_h1]:font-bold [&_h1]:mt-4 [&_h1]:mb-2 [&_h1]:text-gray-900
              [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-gray-900
              [&_h3]:text-xl [&_h3]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-gray-900
              [&_h4]:text-lg [&_h4]:font-semibold [&_h4]:mt-3 [&_h4]:mb-1.5 [&_h4]:text-gray-900
              [&_p]:mb-3 [&_p]:text-gray-800
              [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-3
              [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-3
              [&_li]:mb-1
              [&_blockquote]:border-l-4 [&_blockquote]:border-red-600 [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:my-3 [&_blockquote]:text-gray-600
              [&_table]:w-full [&_table]:border-collapse [&_table]:my-4
              [&_th]:border [&_th]:border-gray-300 [&_th]:p-2 [&_th]:bg-gray-100 [&_th]:text-left [&_th]:font-semibold
              [&_td]:border [&_td]:border-gray-300 [&_td]:p-2
              [&_a]:text-red-600 [&_a]:underline
              [&_pre]:bg-gray-900 [&_pre]:text-gray-100 [&_pre]:p-3 [&_pre]:rounded [&_pre]:my-3 [&_pre]:font-mono [&_pre]:text-xs
              [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-xl [&_img]:cursor-pointer [&_img]:shadow-sm
            `}
          />

          {/* Visual Selection & Drag-to-Resize Overlay (never saved to HTML) */}
          {overlayRect && (
            <div
              style={{
                top: overlayRect.top,
                left: overlayRect.left,
                width: overlayRect.width,
                height: overlayRect.height,
              }}
              className="pointer-events-none absolute border-2 border-red-600 rounded-xl z-10"
            >
              <div
                onPointerDown={handleResizePointerDown}
                title="Drag to resize image"
                className="pointer-events-auto absolute -bottom-1.5 -right-1.5 size-3.5 rounded-sm bg-red-600 border-2 border-white shadow cursor-nwse-resize"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
