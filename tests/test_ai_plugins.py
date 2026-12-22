import hashlib
import json
import os
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path
from zipfile import ZipFile
import importlib.util
import shutil
import subprocess
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("build_ai_plugins", ROOT / "scripts/build-ai-plugins.py")
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


def packaging_bash():
    if os.name != "nt":
        return shutil.which("bash")

    git = shutil.which("git")
    if not git:
        raise RuntimeError("Git for Windows is required for the installer acceptance test")
    exec_path = Path(subprocess.check_output([git, "--exec-path"], text=True).strip()).resolve()
    if exec_path.name != "git-core" or exec_path.parent.name != "libexec":
        raise RuntimeError(f"Unexpected Git for Windows exec path: {exec_path}")
    git_root = exec_path.parents[2]
    candidates = (git_root / "usr/bin/bash.exe", git_root / "bin/bash.exe")
    requested = os.environ.get("FROG_GATE_BASH")
    if requested:
        candidate = Path(requested)
        if candidate.suffix.lower() != ".exe":
            candidate = candidate.with_suffix(".exe")
        if not candidate.is_absolute() or candidate.resolve() not in {path.resolve() for path in candidates}:
            raise RuntimeError(f"Installer acceptance shell is not Git Bash: {requested}")
        if not candidate.is_file():
            raise RuntimeError(f"Git Bash is missing: {candidate}")
        return str(candidate.resolve())

    for candidate in candidates:
        if candidate.is_file():
            return str(candidate.resolve())
    raise RuntimeError(f"No Git Bash executable found under {git_root}")


class PluginPackagingTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name)
        self.binary = self.path / "fake-bin"
        self.binary.write_bytes(b"binary-fixture" * 200)

    def test_release_pipeline_includes_four_architectures_and_both_clients(self):
        workflow = (ROOT / ".github/workflows/electron.yml").read_text(encoding="utf-8")
        self.assertIn("build-ai-plugins:", workflow)
        self.assertIn("  build-electron:\\n    needs: [preflight]".replace("\\n", "\n"), workflow)
        self.assertIn("cancel-in-progress: false", workflow)
        self.assertIn("needs: [preflight, build-electron, build-ai-plugins]", workflow)
        for target in ("linux-x64", "windows-x64", "macos-arm64", "macos-x64"):
            self.assertIn("target: " + target, workflow)
        self.assertIn("for client in claude chatgpt", workflow)
        self.assertIn("sha256sum -c SHA256SUMS.txt", workflow)
        self.assertIn("SHA256SUMS-AI-PLUGINS.txt", workflow)
        self.assertIn("frogconvert-claude-workspace-v$version.zip", workflow)
        self.assertIn("files: installers/*", workflow)

    def test_desktop_installers_are_verified_before_plugin_archives(self):
        workflow = (ROOT / ".github/workflows/electron.yml").read_text(encoding="utf-8")
        installer_upload = workflow.split("name: Upload Artifacts", 1)[1].split("build-ai-plugins:", 1)[0]
        self.assertIn("if-no-files-found: error", installer_upload)
        self.assertLess(workflow.index("name: One installer per platform"),
                        workflow.index("name: Download exact-commit native plugin archives"))
        self.assertIn("path: desktop-builds", workflow)
        self.assertIn("merge-multiple: false", workflow)
        block = workflow.split("      - name: One installer per platform\n", 1)[1]
        script = textwrap.dedent(block.split("        run: |\n", 1)[1].split("\n      - name:", 1)[0])
        bash = packaging_bash()
        if not bash:
            self.skipTest("Bash is required to exercise the installer acceptance step")
        print(f"Installer acceptance shell: {bash}")
        platform_files = {
            "linux": "frogConvert-3.5.14.AppImage",
            "win": "frogConvert Setup 3.5.14.exe",
            "mac": "frogConvert-3.5.14-arm64-mac.zip",
        }
        for scenario in ("complete", "missing-mac", "empty-mac"):
            with self.subTest(scenario=scenario), tempfile.TemporaryDirectory() as root:
                root = Path(root)
                for platform, filename in platform_files.items():
                    directory = root / "desktop-builds" / f"convert-desktop-{platform}"
                    directory.mkdir(parents=True)
                    if platform == "mac" and scenario == "missing-mac":
                        continue
                    data = b"" if platform == "mac" and scenario == "empty-mac" else b"installer"
                    (directory / filename).write_bytes(data)
                plugin_dir = root / "plugin-builds"
                plugin_dir.mkdir()
                (plugin_dir / "frogconvert-claude-macos-arm64-v3.5.14.zip").write_bytes(b"plugin")
                result = subprocess.run([bash, "-e", "-c", script], cwd=root,
                                        capture_output=True, text=True)
                if scenario == "complete":
                    self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                    self.assertEqual(
                        {file.name for file in (root / "installers").iterdir()},
                        set(platform_files.values()),
                    )
                else:
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn("installer for mac", result.stdout)

    @unittest.skipUnless(os.name == "nt", "Windows-specific executable selection")
    def test_windows_packaging_shell_rejects_non_git_executable(self):
        with patch.dict(os.environ, {"FROG_GATE_BASH": sys.executable}):
            with self.assertRaisesRegex(RuntimeError, "not Git Bash"):
                packaging_bash()

    def test_expensive_native_preview_is_manual_only(self):
        workflow = (ROOT / ".github/workflows/ai-plugins.yml").read_text(encoding="utf-8")
        for job in ("native-linux-probe", "native-cross-platform-probe"):
            self.assertIn(
                f"  {job}:\\n    if: github.event_name == 'workflow_dispatch'".replace("\\n", "\n"),
                workflow,
            )

    def test_native_preview_uploads_expire_after_one_day(self):
        workflow = (ROOT / ".github/workflows/ai-plugins.yml").read_text(encoding="utf-8")
        uploads = workflow.split("uses: actions/upload-artifact@")[1:]
        self.assertEqual(len(uploads), 2)
        for upload in uploads:
            step = upload.split("\n      - ", 1)[0].split("\n  native-", 1)[0]
            self.assertIn("          retention-days: 1", step.splitlines())

    def test_published_release_and_tag_integrity_guard(self):
        workflow = (ROOT / ".github/workflows/electron.yml").read_text(encoding="utf-8")
        self.assertIn("Manual release must run from master", workflow)
        self.assertIn('refs/tags/$TAG^{commit}', workflow)
        self.assertIn("Existing tag points at another commit", workflow)
        self.assertIn("git ls-remote --exit-code --tags", workflow)
        self.assertIn("Failed to verify remote tag; refusing release", workflow)
        self.assertIn("Published $TAG is immutable", workflow)
        self.assertIn("Published release cannot be rewritten", workflow)
        self.assertIn('echo "draft=true" >> "$GITHUB_OUTPUT"', workflow)

    def test_source_chatgpt_manifest_matches_engine(self):
        manifest = json.loads((ROOT / "integrations/ai-plugins/chatgpt/plugin.json").read_text(encoding="utf-8"))
        engine = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["version"], engine["version"])
        self.assertEqual(manifest["name"], "frogconvert")
        self.assertEqual(manifest["extensions"]["com.openai"]["interface"]["displayName"], "frogConvert")
        claude = json.loads((ROOT / "integrations/ai-plugins/claude/.claude-plugin/plugin.json").read_text(encoding="utf-8"))
        self.assertEqual(claude["version"], engine["version"])
        release_notes = (ROOT / ".github/RELEASE_NOTES.md").read_text(encoding="utf-8")
        version = engine["version"]
        self.assertIn("## What\u0027s new in " + version, release_notes)
        changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
        self.assertIn(f"## [{version}]", changelog)

    def test_required_native_binary(self):
        with self.assertRaises(ValueError):
            builder.plugin_files("claude", "3.4.7", "linux-x64", self.path / "missing")
        with self.assertRaises(ValueError):
            builder.plugin_files("claude", "3.4.7", "linux-x64", self.path / "empty")

    def test_both_clients_and_targets(self):
        version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
        for target in builder.TARGETS:
            for client in builder.CLIENTS:
                files = builder.plugin_files(client, version, target, self.binary)
                mcp_path = ".mcp.json" if client == "claude" else "mcp.json"
                manifest_path = ".claude-plugin/plugin.json" if client == "claude" else "plugin.json"
                mcp = json.loads(files[mcp_path])["mcpServers"]["frogconvert"]
                expected_name = "frogconvert.exe" if target.startswith("windows") else "frogconvert"
                self.assertEqual(mcp["args"], ["mcp"])
                self.assertEqual(mcp["env"]["FROGCONVERT_DISABLE_BROWSER_BRIDGE"], "1")
                self.assertEqual(mcp["env"]["FROGCONVERT_DENY_OVERWRITE"], "1")
                self.assertEqual(mcp["env"]["FROGCONVERT_ESSENTIALS"], "1")
                self.assertEqual(mcp["command"], (
                    "${CLAUDE_PLUGIN_ROOT}" if client == "claude" else "${PLUGIN_ROOT}"
                ) + "/bin/" + expected_name)
                self.assertEqual(files["bin/" + expected_name], self.binary.read_bytes())
                for notice in ("LICENSE", "LICENSE.upstream-GPLv2", "COPYRIGHT"):
                    self.assertEqual(files[notice], (ROOT / notice).read_bytes())
                self.assertEqual(json.loads(files[manifest_path])["version"], version)
                self.assertEqual(files["assets/frogconvert-icon.png"], (ROOT / "public/icon-512.png").read_bytes())
                if client == "chatgpt":
                    ui = json.loads(files["plugin.json"])["extensions"]["com.openai"]["interface"]
                    self.assertEqual(ui["logo"], "./assets/frogconvert-icon.png")
                    self.assertEqual(ui["composerIcon"], ui["logo"])
                    self.assertLessEqual(len(ui["shortDescription"]), 30)
                    compat = json.loads(files[".codex-plugin/plugin.json"])
                    self.assertEqual(compat["version"], version)
                    self.assertEqual(compat["interface"]["logo"], ui["logo"])
                self.assertEqual(len([x for x in files if x.endswith("/SKILL.md")]), 4)

    def test_rejects_symlinked_native_binary(self):
        external = self.path / "external-binary"
        external.write_bytes(b"secret-fixture" * 200)
        linked = self.path / "linked-executable"
        linked.symlink_to(external)
        with self.assertRaisesRegex(ValueError, "symlink"):
            builder.plugin_files("claude", "3.5.0", "linux-x64", linked)

    def test_cli_rejects_symlinked_native_binary(self):
        external = self.path / "outside-binary"
        external.write_bytes(b"unintended-local-content" * 100)
        linked = self.path / "linked-executable-cli"
        linked.symlink_to(external)
        output = self.path / "cli-output"

        result = subprocess.run(
            [
                sys.executable,
                str(ROOT / "scripts/build-ai-plugins.py"),
                "--target", "linux-x64",
                "--binary", str(linked),
                "--out", str(output),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("symlink", result.stderr)
        self.assertFalse(list(output.glob("*.zip")))

    def test_rejects_symlinked_plugin_content_and_shared_skill(self):
        version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
        secret = self.path / "not-for-distribution.txt"
        secret.write_text("private local content")
        source = self.path / "source"
        shutil.copytree(builder.SOURCE, source)
        (source / "claude" / "unexpected.txt").symlink_to(secret)
        with patch.object(builder, "SOURCE", source), self.assertRaisesRegex(ValueError, "Symlinked plugin source"):
            builder.plugin_files("claude", version, "linux-x64", self.binary)

        skills = self.path / "skills"
        shutil.copytree(builder.SKILLS, skills)
        original = skills / "convert-files" / "SKILL.md"
        original.unlink()
        original.symlink_to(secret)
        with patch.object(builder, "SKILLS", skills), self.assertRaisesRegex(ValueError, "Symlinked shared skill"):
            builder.plugin_files("chatgpt", version, "linux-x64", self.binary)

    def test_rejects_chatgpt_symlink_before_writing_any_archive(self):
        secret = self.path / "unintended-chatgpt-content"
        secret.write_text("private fixture")
        source = self.path / "source"
        shutil.copytree(builder.SOURCE, source)
        (source / "chatgpt" / "unexpected.txt").symlink_to(secret)
        output = self.path / "packages"

        with patch.object(builder, "SOURCE", source), self.assertRaisesRegex(ValueError, "Symlinked plugin source"):
            builder.build(output, "linux-x64", self.binary)
        self.assertFalse(list(output.glob("*.zip")))

    def test_zip_contains_executable_and_valid_checksums(self):
        first = builder.build(self.path / "a", "linux-x64", self.binary)
        second = builder.build(self.path / "b", "linux-x64", self.binary)
        self.assertEqual(sorted(x.name for x in first.iterdir()), sorted(x.name for x in second.iterdir()))
        for p in first.iterdir():
            self.assertEqual(p.read_bytes(), (second / p.name).read_bytes())
        sums = (first / "SHA256SUMS.txt").read_text(encoding="utf-8")
        for archive in first.glob("*.zip"):
            self.assertIn(hashlib.sha256(archive.read_bytes()).hexdigest() + "  " + archive.name, sums)
            with ZipFile(archive) as z:
                names = z.namelist()
                if "claude-workspace" in archive.name:
                    manifest = json.loads(z.read(".claude-plugin/plugin.json"))
                    self.assertEqual(manifest["name"], "frogconvert")
                    self.assertEqual(manifest["version"], json.loads((ROOT / "package.json").read_text())["version"])
                    self.assertEqual(len([n for n in names if n.startswith("skills/") and n.endswith("/SKILL.md")]), 4)
                    self.assertNotIn(".mcp.json", names)
                    self.assertFalse(any(n.startswith("bin/") or n.endswith(".exe") for n in names))
                    self.assertFalse(any(n.startswith("frogconvert/") for n in names))
                    self.assertIn(b"no local executable", z.read("INSTALL.md"))
                else:
                    binary_info = z.getinfo("frogconvert/bin/frogconvert")
                    self.assertEqual((binary_info.external_attr >> 16) & 0o777, 0o755)
                    self.assertEqual(z.read(binary_info.filename), self.binary.read_bytes())
                    for notice in ("LICENSE", "LICENSE.upstream-GPLv2", "COPYRIGHT"):
                        self.assertEqual(z.read("frogconvert/" + notice), (ROOT / notice).read_bytes())


if __name__ == "__main__":
    unittest.main()
