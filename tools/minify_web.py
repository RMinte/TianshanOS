#!/usr/bin/env python3
"""
TianshanOS Web 资源优化脚本

对 web 目录下的 JS/CSS 文件进行就地压缩（minify）+ gzip 预压缩。
纯 Python 实现，不依赖 Node.js / terser / csso。

用法:
    python3 tools/minify_web.py <build_dir> [--gzip] [--stamp-assets] [--spiffs-dir DIR]
    
例如:
    python3 tools/minify_web.py build/web_optimized --gzip --stamp-assets --spiffs-dir build/web_spiffs
"""

import argparse
import os
import shutil
import re
import sys
import glob
import gzip as gzip_module
import hashlib
from pathlib import Path


def minify_js(source: str) -> str:
    """简易 JS 压缩：移除注释和多余空白，保留字符串内容"""
    result = []
    i = 0
    n = len(source)
    
    while i < n:
        # 字符串字面量（单引号/双引号/模板字符串）
        if source[i] in ('"', "'", '`'):
            quote = source[i]
            result.append(source[i])
            i += 1
            while i < n:
                if source[i] == '\\' and i + 1 < n:
                    result.append(source[i])
                    result.append(source[i + 1])
                    i += 2
                elif source[i] == quote:
                    result.append(source[i])
                    i += 1
                    break
                else:
                    result.append(source[i])
                    i += 1
        # 单行注释
        elif source[i] == '/' and i + 1 < n and source[i + 1] == '/':
            # 跳到行尾
            while i < n and source[i] != '\n':
                i += 1
        # 多行注释
        elif source[i] == '/' and i + 1 < n and source[i + 1] == '*':
            i += 2
            while i < n - 1:
                if source[i] == '*' and source[i + 1] == '/':
                    i += 2
                    break
                i += 1
            else:
                i = n
        # 正则表达式字面量（简化处理）
        elif source[i] == '/' and i > 0 and result and result[-1] in ('=', '(', ',', '!', '&', '|', '?', ':', ';', '{', '}', '[', '\n'):
            result.append(source[i])
            i += 1
            while i < n:
                if source[i] == '\\' and i + 1 < n:
                    result.append(source[i])
                    result.append(source[i + 1])
                    i += 2
                elif source[i] == '/':
                    result.append(source[i])
                    i += 1
                    # Regex flags
                    while i < n and source[i].isalpha():
                        result.append(source[i])
                        i += 1
                    break
                else:
                    result.append(source[i])
                    i += 1
        else:
            result.append(source[i])
            i += 1
    
    text = ''.join(result)
    
    # 合并多余空行为单个换行
    text = re.sub(r'\n\s*\n+', '\n', text)
    # 移除行首空白（保留至少一个空格在关键字之间）
    lines = []
    for line in text.split('\n'):
        stripped = line.strip()
        if stripped:
            lines.append(stripped)
    text = '\n'.join(lines)
    
    return text


def minify_css(source: str) -> str:
    """CSS 压缩：移除注释和多余空白"""
    # 引号内的空格、标点和注释样式文本都是数据。一次识别字符串和注释，避免互相干扰。
    parts = re.split(r"""("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|/\*.*?\*/""", source, flags=re.DOTALL)
    result = []
    plain = [parts[0]]
    for literal, tail in zip(parts[1::2], parts[2::2]):
        if literal is None:  # 注释两侧的代码连起来压缩
            plain.append(tail)
        else:
            result.extend((_compact_css(''.join(plain)), literal))
            plain = [tail]
    result.append(_compact_css(''.join(plain)))
    return ''.join(result).strip()


def _compact_css(source: str) -> str:
    result = re.sub(r'\s+', ' ', source)
    # 移除 { } ; : , 前后多余空格
    result = re.sub(r'\s*([{}:;,>~])\s*', r'\1', result)
    # 恢复某些必要的空格（如 "and (" in media queries）
    result = re.sub(r'\band\(', 'and (', result)
    result = re.sub(r'(?<!:)\bnot\(', 'not (', result)
    # 移除末尾分号（在 } 前）
    result = result.replace(';}', '}')
    return result


def process_directory(web_dir: str) -> None:
    """处理 web 目录下所有 JS/CSS 文件"""
    if not os.path.isdir(web_dir):
        print(f"Error: {web_dir} is not a directory")
        sys.exit(1)
    
    total_saved = 0
    
    # 处理 JS 文件
    for filepath in glob.glob(os.path.join(web_dir, '**', '*.js'), recursive=True):
        # Preserve third-party release bytes; gzip still runs below.
        if Path(filepath).relative_to(web_dir).parts[0] == 'vendor' or Path(filepath).relative_to(web_dir).as_posix() in {'js/workbench.js', 'css/glass.css'}:
            continue
        original_size = os.path.getsize(filepath)
        with open(filepath, 'r', encoding='utf-8') as f:
            content = f.read()
        
        minified = minify_js(content)
        
        with open(filepath, 'w', encoding='utf-8') as f:
            f.write(minified)
        
        new_size = os.path.getsize(filepath)
        saved = original_size - new_size
        total_saved += saved
        pct = (saved / original_size * 100) if original_size > 0 else 0
        rel_path = os.path.relpath(filepath, web_dir)
        print(f"  JS  {rel_path}: {original_size:,} -> {new_size:,} ({pct:.1f}% saved)")
    
    # 处理 CSS 文件
    for filepath in glob.glob(os.path.join(web_dir, '**', '*.css'), recursive=True):
        # Preserve third-party release bytes; gzip still runs below.
        if Path(filepath).relative_to(web_dir).parts[0] == 'vendor' or Path(filepath).relative_to(web_dir).as_posix() in {'js/workbench.js', 'css/glass.css'}:
            continue
        original_size = os.path.getsize(filepath)
        with open(filepath, 'r', encoding='utf-8') as f:
            content = f.read()
        
        minified = minify_css(content)
        
        with open(filepath, 'w', encoding='utf-8') as f:
            f.write(minified)
        
        new_size = os.path.getsize(filepath)
        saved = original_size - new_size
        total_saved += saved
        pct = (saved / original_size * 100) if original_size > 0 else 0
        rel_path = os.path.relpath(filepath, web_dir)
        print(f"  CSS {rel_path}: {original_size:,} -> {new_size:,} ({pct:.1f}% saved)")
    
    print(f"\n  Total saved: {total_saved:,} bytes ({total_saved / 1024:.1f} KB)")


def asset_index_version(source: str, version: str) -> str:
    """One build identity for static URLs and the dynamic language/vendor loader."""
    source = re.sub(r"((?:src|href)=[\"']/[^\"'?#]+\?v=)[^\"'&]+",
                    lambda match: match[1] + version, source)
    source, count = re.subn(r"(window\.TS_ASSET_VERSION\s*=\s*)'[^']*'",
                            lambda match: match[1] + "'" + version + "'", source)
    if count != 1:
        raise ValueError('index.html must declare exactly one TS_ASSET_VERSION')
    return source


def manifest_asset_version(source: str, version: str) -> str:
    return re.sub(r'("src"\s*:\s*"/[^"?#]+\?v=)[^"&]+',
                  lambda match: match[1] + version, source)


def stamp_assets(web_dir: str) -> str:
    """Hash packaged content; ignore existing compression and the stamp itself."""
    root = Path(web_dir)
    index = root / 'index.html'
    source = index.read_text(encoding='utf-8')
    manifest = root / 'manifest.json'
    manifest_source = manifest.read_text(encoding='utf-8') if manifest.is_file() else None
    digest = hashlib.sha256()
    for path in sorted(root.rglob('*')):
        if not path.is_file() or path.name.startswith('.') or path.suffix == '.gz':
            continue
        if path == index:
            content = asset_index_version(source, '__ASSET_VERSION__').encode('utf-8')
        elif path == manifest and manifest_source is not None:
            content = manifest_asset_version(manifest_source, '__ASSET_VERSION__').encode('utf-8')
        else:
            content = path.read_bytes()
        digest.update(path.relative_to(root).as_posix().encode('utf-8') + b'\0')
        digest.update(len(content).to_bytes(8, 'big'))
        digest.update(content)
    version = digest.hexdigest()[:16]
    index.write_text(asset_index_version(source, version), encoding='utf-8')
    if manifest_source is not None:
        manifest.write_text(manifest_asset_version(manifest_source, version), encoding='utf-8')
    print(f"  Asset version: {version}")
    return version


def gzip_directory(web_dir: str) -> None:
    """对 web 目录下所有 JS/CSS/HTML 文件生成 .gz 副本"""
    if not os.path.isdir(web_dir):
        print(f"Error: {web_dir} is not a directory")
        sys.exit(1)
    
    extensions = ('*.js', '*.css', '*.html')
    total_original = 0
    total_compressed = 0
    count = 0
    
    for ext in extensions:
        for filepath in glob.glob(os.path.join(web_dir, '**', ext), recursive=True):
            original_size = os.path.getsize(filepath)
            gz_path = filepath + '.gz'
            
            with open(filepath, 'rb') as f_in:
                with open(gz_path, 'wb') as raw_out:
                    with gzip_module.GzipFile(filename='', mode='wb', fileobj=raw_out, compresslevel=9, mtime=0) as f_out:
                        f_out.write(f_in.read())
            
            gz_size = os.path.getsize(gz_path)
            total_original += original_size
            total_compressed += gz_size
            count += 1
            
            pct = (1 - gz_size / original_size) * 100 if original_size > 0 else 0
            rel_path = os.path.relpath(filepath, web_dir)
            print(f"  GZ  {rel_path}: {original_size:,} -> {gz_size:,} ({pct:.1f}% smaller)")
    
    if total_original > 0:
        overall_pct = (1 - total_compressed / total_original) * 100
        print(f"\n  Gzipped {count} files: {total_original:,} -> {total_compressed:,} ({overall_pct:.1f}% overall)")


def stage_spiffs(root: Path, destination: Path) -> None:
    """Stage a fresh image tree without touching the optimized originals."""
    if root.resolve() in destination.resolve().parents:
        raise ValueError('SPIFFS staging must be outside the optimized directory')
    destination.mkdir(parents=True)
    for path in root.rglob('*'):
        if not path.is_file() or Path(str(path) + '.gz').is_file():
            continue
        if path.suffix == '.gz':
            original = path.with_suffix('')
            if original.exists() and gzip_module.decompress(path.read_bytes()) != original.read_bytes():
                raise ValueError(f'Gzip differs from built resource: {original.relative_to(root)}')
        target = destination / path.relative_to(root)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Optimize a build copy of the WebUI.')
    parser.add_argument('web_dir')
    parser.add_argument('--gzip', action='store_true')
    parser.add_argument('--stamp-assets', action='store_true')
    parser.add_argument('--spiffs-dir', type=Path, help='New directory to package into www.bin')
    args = parser.parse_args()

    print(f"Minifying web resources in {args.web_dir}...")
    process_directory(args.web_dir)
    if args.stamp_assets:
        stamp_assets(args.web_dir)
    if args.gzip:
        gzip_directory(args.web_dir)
    if args.spiffs_dir:
        stage_spiffs(Path(args.web_dir), args.spiffs_dir)
    print("Done.")
