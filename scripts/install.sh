#!/usr/bin/env bash
# macKali Installer Engine (v2: single install profile)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# shellcheck disable=SC1091
source "$SCRIPT_DIR/lib/common.sh"

ACTION="interactive"
PROFILE="default"
PRESET=""
WITH_IDS=()
WITHOUT_IDS=()
DRY_RUN=false
DO_BACKUP=true
CURSORS_ONLY=false
APPLY_APPEARANCE=true
TRAFFIC_LIGHTS_ONLY=false
APPEARANCE_MODE="dark"
MODE_EXPLICIT=false
APPLY_EXTENSIONS=true
APPLY_WALLPAPER=false
DOCK_ONLY=false
CHECK_UPDATES=true

# Banner
print_banner() {
  local ver
  ver="$(get_mackali_version "$REPO_ROOT")"
  echo ""
  printf '%b\n' "              \033[38;2;49;147;249m▄\033[38;2;51;150;253m\033[48;2;52;155;255m▀\033[38;2;49;149;253m\033[48;2;46;145;255m▀\033[38;2;44;136;246m\033[48;2;41;133;244m▀\033[0m     \033[38;2;211;218;227m▄\033[38;2;228;234;239m▄\033[38;2;204;212;222m▄\033[0m         "
  printf '%b\n' "         \033[38;2;50;147;250m▄\033[38;2;50;147;251m\033[48;2;52;158;255m▀\033[38;2;44;142;251m\033[48;2;45;148;255m▀\033[0m\033[38;2;35;126;241m▄\033[38;2;47;142;247m▄\033[38;2;53;157;255m\033[48;2;47;148;255m▀\033[38;2;43;137;245m\033[48;2;40;134;243m▀\033[38;2;41;136;249m\033[48;2;38;132;247m▀\033[38;2;36;128;241m\033[48;2;34;124;240m▀\033[0m   \033[38;2;247;253;255m▄\033[38;2;232;237;242m\033[48;2;234;239;245m▀\033[38;2;245;251;255m\033[48;2;228;234;241m▀\033[38;2;250;255;255m\033[48;2;228;235;246m▀\033[0m\033[38;2;201;210;220m▀\033[0m         "
  printf '%b\n' "      \033[38;2;48;153;255m▄\033[0m  \033[38;2;48;144;248m\033[48;2;45;139;246m▀\033[38;2;43;139;249m\033[48;2;40;133;245m▀\033[38;2;37;129;241m\033[48;2;34;126;240m▀\033[38;2;32;123;242m\033[48;2;27;117;236m▀\033[38;2;40;133;243m\033[48;2;34;125;240m▀\033[38;2;42;135;246m\033[48;2;39;132;244m▀\033[38;2;37;129;241m\033[48;2;33;123;238m▀\033[38;2;34;127;245m\033[48;2;30;122;242m▀\033[38;2;30;120;239m\033[48;2;26;115;235m▀\033[0m \033[38;2;192;201;211m▄\033[38;2;220;225;233m\033[48;2;254;255;255m▀\033[38;2;240;245;250m\033[48;2;235;241;250m▀\033[38;2;226;232;240m\033[48;2;214;222;232m▀\033[38;2;236;244;255m\033[48;2;184;194;208m▀\033[0m\033[38;2;185;195;208m▀\033[0m          "
  printf '%b\n' "     \033[38;2;49;145;250m\033[48;2;47;142;248m▀\033[38;2;49;155;255m\033[48;2;40;133;244m▀\033[38;2;38;133;250m\033[48;2;36;133;253m▀\033[0m\033[38;2;28;116;237m▄\033[38;2;41;135;244m▀\033[38;2;39;137;255m\033[48;2;34;129;248m▀\033[38;2;30;120;236m\033[48;2;30;128;255m▀\033[38;2;26;117;243m\033[48;2;23;111;234m▀\033[0m\033[38;2;27;117;238m▀\033[38;2;35;126;241m▀\033[38;2;32;129;255m\033[48;2;29;121;248m▀\033[38;2;28;125;255m\033[48;2;24;113;238m▀\033[0m\033[38;2;22;111;234m▀\033[0m \033[38;2;189;195;208m▀\033[38;2;216;223;233m▀\033[0m   \033[38;2;215;219;227m▄\033[38;2;220;225;231m▄\033[38;2;221;225;232m▄\033[38;2;220;224;232m▄\033[38;2;215;220;229m▄\033[0m      "
  printf '%b\n' "     \033[38;2;43;139;246m▀\033[38;2;40;136;251m\033[48;2;38;136;255m▀\033[38;2;31;122;240m\033[48;2;32;132;255m▀\033[38;2;25;113;235m\033[48;2;23;111;233m▀\033[0m          \033[38;2;238;240;243m▄\033[38;2;220;224;230m\033[48;2;255;255;255m▀\033[38;2;226;230;234m▀\033[38;2;235;238;241m\033[48;2;254;255;255m▀\033[38;2;249;252;255m\033[48;2;245;247;250m▀\033[38;2;255;255;255m\033[48;2;243;245;248m▀\033[48;2;241;243;247m▀\033[48;2;238;242;246m▀\033[38;2;254;255;255m\033[48;2;237;240;245m▀\033[48;2;235;239;244m▀\033[38;2;246;251;255m\033[48;2;234;238;243m▀\033[38;2;224;230;237m\033[48;2;243;247;253m▀\033[0m\033[38;2;240;245;252m▄\033[38;2;189;195;208m▄\033[0m  "
  printf '%b\n' "  \033[38;2;48;144;248m\033[48;2;48;145;251m▀\033[38;2;45;144;255m\033[48;2;39;132;243m▀\033[38;2;33;125;240m\033[48;2;35;134;255m▀\033[0m\033[38;2;24;113;234m▄\033[0m \033[38;2;30;126;251m▀\033[0m  \033[38;2;49;147;251m▄\033[38;2;47;145;251m▄\033[38;2;48;148;255m▄\033[38;2;44;140;250m\033[48;2;46;146;255m▀\033[38;2;42;137;247m\033[48;2;43;140;255m▀\033[38;2;40;133;244m\033[48;2;40;135;250m▀\033[38;2;39;134;248m\033[48;2;39;135;254m▀\033[38;2;36;129;241m\033[48;2;35;127;241m▀\033[0m \033[38;2;240;241;244m\033[48;2;238;240;243m▀\033[38;2;255;255;255m\033[48;2;254;255;255m▀\033[38;2;245;247;249m\033[48;2;244;246;249m▀\033[38;2;243;245;248m▀\033[38;2;243;245;249m\033[48;2;242;245;248m▀\033[38;2;242;245;248m\033[48;2;240;243;248m▀\033[38;2;240;243;247m\033[48;2;239;242;247m▀\033[38;2;238;242;246m\033[48;2;237;241;246m▀\033[38;2;237;240;246m\033[48;2;235;239;245m▀\033[38;2;235;239;245m\033[48;2;234;238;244m▀\033[38;2;233;238;244m\033[48;2;232;237;243m▀\033[38;2;229;234;241m\033[48;2;231;236;242m▀\033[38;2;235;239;246m\033[48;2;227;232;240m▀\033[38;2;235;242;250m\033[48;2;239;245;252m▀\033[0m\033[38;2;206;214;224m▄\033[0m    ${COLOR_BOLD}macKali${COLOR_RESET}  ${COLOR_GREEN}v${ver}${COLOR_RESET}"
  printf '%b\n' "  \033[38;2;45;140;247m▀\033[38;2;42;142;255m\033[48;2;38;129;243m▀\033[38;2;32;129;255m\033[48;2;31;127;251m▀\033[0m\033[38;2;23;111;234m▀\033[0m  \033[38;2;51;151;252m▄\033[38;2;50;150;253m\033[48;2;49;147;255m▀\033[38;2;51;153;255m\033[48;2;45;140;245m▀\033[38;2;46;142;251m\033[48;2;44;138;245m▀\033[38;2;43;136;245m\033[48;2;42;136;245m▀\033[38;2;41;135;244m\033[48;2;40;133;244m▀\033[38;2;39;132;243m\033[48;2;38;131;243m▀\033[38;2;37;130;242m\033[48;2;36;128;241m▀\033[38;2;36;130;246m\033[48;2;35;129;246m▀\033[38;2;34;125;241m\033[48;2;32;123;240m▀\033[0m \033[38;2;236;239;242m\033[48;2;235;238;242m▀\033[38;2;253;255;255m\033[48;2;251;253;255m▀\033[38;2;243;245;248m\033[48;2;242;244;247m▀\033[38;2;243;245;249m\033[48;2;241;244;248m▀\033[38;2;241;244;248m\033[48;2;240;243;247m▀\033[38;2;239;242;247m\033[48;2;238;241;246m▀\033[38;2;238;241;246m\033[48;2;236;240;245m▀\033[38;2;236;240;245m\033[48;2;235;239;244m▀\033[38;2;234;238;244m\033[48;2;233;237;244m▀\033[38;2;232;237;243m\033[48;2;231;236;243m▀\033[38;2;231;236;242m\033[48;2;229;235;242m▀\033[38;2;229;234;241m\033[48;2;228;233;241m▀\033[38;2;227;233;240m\033[48;2;226;232;240m▀\033[38;2;226;232;240m\033[48;2;223;229;237m▀\033[38;2;224;231;241m\033[48;2;230;238;247m▀\033[0m\033[38;2;190;200;211m▄\033[0m   macOS Desktop Customization for Linux GNOME"
  printf '%b\n' "      \033[38;2;50;147;250m▄\033[38;2;50;149;251m\033[48;2;52;155;255m▀\033[38;2;49;146;251m\033[48;2;46;141;246m▀\033[38;2;45;140;246m\033[48;2;45;140;247m▀\033[38;2;44;139;247m\033[48;2;43;137;246m▀\033[38;2;43;136;245m\033[48;2;41;135;245m▀\033[38;2;41;134;244m\033[48;2;39;132;244m▀\033[38;2;39;132;243m\033[48;2;37;130;243m▀\033[38;2;37;129;242m\033[48;2;35;127;240m▀\033[38;2;35;126;240m\033[48;2;34;124;239m▀\033[38;2;34;126;245m\033[48;2;33;129;252m▀\033[38;2;32;121;238m\033[48;2;30;120;237m▀\033[0m \033[38;2;234;238;241m\033[48;2;233;236;241m▀\033[38;2;250;252;255m\033[48;2;249;251;255m▀\033[38;2;240;243;247m\033[48;2;239;242;246m▀\033[48;2;239;242;247m▀\033[38;2;238;242;246m\033[48;2;237;241;246m▀\033[38;2;237;240;246m\033[48;2;235;239;245m▀\033[38;2;235;239;245m\033[48;2;234;238;244m▀\033[38;2;233;238;244m\033[48;2;232;237;243m▀\033[38;2;231;236;243m\033[48;2;230;235;242m▀\033[38;2;230;235;242m\033[48;2;228;234;241m▀\033[38;2;228;234;241m\033[48;2;227;233;241m▀\033[38;2;226;232;240m\033[48;2;224;231;239m▀\033[38;2;224;230;238m\033[48;2;221;228;237m▀\033[38;2;220;226;235m\033[48;2;218;225;234m▀\033[38;2;227;234;244m\033[48;2;224;232;242m▀\033[38;2;193;203;215m\033[48;2;195;204;217m▀\033[0m"
  printf '%b\n' "      \033[38;2;49;144;248m\033[48;2;49;147;254m▀\033[38;2;48;144;251m\033[48;2;46;140;247m▀\033[38;2;45;140;246m\033[48;2;44;139;246m▀\033[38;2;44;138;246m\033[48;2;42;136;245m▀\033[38;2;42;135;245m\033[48;2;41;134;244m▀\033[38;2;40;133;244m\033[48;2;39;131;243m▀\033[38;2;38;131;243m\033[48;2;36;129;242m▀\033[38;2;36;127;240m\033[48;2;36;132;251m▀\033[38;2;36;133;254m\033[48;2;34;127;244m▀\033[0m\033[38;2;33;125;242m▀\033[38;2;30;123;242m▀\033[38;2;28;119;238m▀\033[0m \033[38;2;232;235;240m\033[48;2;231;234;240m▀\033[38;2;247;250;254m\033[48;2;246;249;253m▀\033[38;2;238;241;245m\033[48;2;236;240;245m▀\033[38;2;237;241;246m▀\033[38;2;236;240;245m\033[48;2;234;239;244m▀\033[38;2;234;238;244m\033[48;2;233;237;243m▀\033[38;2;232;237;243m\033[48;2;231;236;243m▀\033[38;2;231;236;242m\033[48;2;229;235;242m▀\033[38;2;229;234;241m\033[48;2;228;233;241m▀\033[38;2;227;233;241m\033[48;2;226;232;240m▀\033[38;2;225;231;239m\033[48;2;223;229;238m▀\033[38;2;222;229;237m\033[48;2;220;227;236m▀\033[38;2;219;226;235m\033[48;2;217;224;234m▀\033[38;2;215;222;232m\033[48;2;214;221;231m▀\033[38;2;222;230;241m\033[48;2;221;229;241m▀\033[38;2;192;200;213m\033[48;2;184;194;208m▀\033[0m   ${COLOR_CYAN}GNOME 46-51 · Wayland Native · Safe Rollback${COLOR_RESET}"
  printf '%b\n' "      \033[38;2;48;145;253m\033[48;2;45;139;246m▀\033[38;2;45;139;246m\033[48;2;44;140;250m▀\033[38;2;43;137;245m\033[48;2;41;135;244m▀\033[38;2;41;135;245m\033[48;2;40;133;244m▀\033[38;2;39;132;244m\033[48;2;38;130;243m▀\033[38;2;37;129;242m\033[48;2;36;128;241m▀\033[38;2;37;134;252m\033[48;2;36;133;255m▀\033[0m\033[38;2;34;125;242m▀\033[0m     \033[38;2;230;233;239m\033[48;2;228;232;239m▀\033[38;2;245;248;253m\033[48;2;243;247;252m▀\033[38;2;235;239;244m\033[48;2;234;238;243m▀\033[38;2;235;239;245m\033[48;2;234;238;244m▀\033[38;2;233;238;244m\033[48;2;232;237;243m▀\033[38;2;231;236;243m\033[48;2;230;235;242m▀\033[38;2;230;235;242m\033[48;2;228;234;241m▀\033[38;2;228;234;241m\033[48;2;227;233;240m▀\033[38;2;226;232;240m\033[48;2;224;230;239m▀\033[38;2;224;230;238m\033[48;2;221;228;237m▀\033[38;2;221;227;236m\033[48;2;218;225;235m▀\033[38;2;218;225;234m\033[48;2;215;223;233m▀\033[38;2;214;222;232m\033[48;2;211;220;230m▀\033[38;2;211;219;230m\033[48;2;212;221;232m▀\033[38;2;215;224;236m\033[48;2;199;208;221m▀\033[0m "
  printf '%b\n' "      \033[38;2;43;138;246m▀\033[38;2;45;144;255m\033[48;2;43;140;252m▀\033[38;2;40;133;243m\033[48;2;39;133;244m▀\033[38;2;39;131;243m\033[48;2;37;129;242m▀\033[38;2;37;129;242m\033[48;2;35;127;241m▀\033[38;2;34;125;240m\033[48;2;33;124;240m▀\033[38;2;35;132;255m\033[48;2;32;125;245m▀\033[0m\033[38;2;30;121;242m▄\033[0m     \033[38;2;227;232;238m\033[48;2;226;231;236m▀\033[38;2;242;246;251m\033[48;2;241;245;251m▀\033[38;2;233;237;243m\033[48;2;231;236;242m▀\033[38;2;232;237;243m\033[48;2;231;236;243m▀\033[38;2;231;236;242m\033[48;2;229;235;242m▀\033[38;2;229;234;241m\033[48;2;228;233;241m▀\033[38;2;227;233;241m\033[48;2;226;232;240m▀\033[38;2;225;231;239m\033[48;2;223;229;238m▀\033[38;2;222;229;237m\033[48;2;220;227;236m▀\033[38;2;219;226;235m\033[48;2;217;224;234m▀\033[38;2;216;223;233m\033[48;2;214;221;232m▀\033[38;2;213;221;231m\033[48;2;211;219;230m▀\033[38;2;209;218;229m\033[48;2;207;215;227m▀\033[38;2;219;228;240m\033[48;2;216;226;239m▀\033[0m\033[38;2;188;197;210m▀\033[0m "
  printf '%b\n' "       \033[38;2;39;131;242m▀\033[38;2;41;142;255m\033[48;2;36;128;241m▀\033[38;2;35;128;241m\033[48;2;38;137;255m▀\033[38;2;34;125;240m\033[48;2;32;122;239m▀\033[38;2;32;123;240m\033[48;2;31;120;238m▀\033[38;2;30;119;237m\033[48;2;29;119;238m▀\033[38;2;30;123;248m\033[48;2;27;115;235m▀\033[38;2;26;117;240m\033[48;2;26;118;245m▀\033[0m\033[38;2;24;114;241m▄\033[38;2;22;110;237m▄\033[38;2;20;105;231m▄\033[0m \033[38;2;225;230;236m\033[48;2;223;228;235m▀\033[38;2;239;244;250m\033[48;2;238;243;249m▀\033[38;2;230;235;241m\033[48;2;229;234;241m▀\033[38;2;230;235;242m\033[48;2;228;234;241m▀\033[38;2;228;234;241m\033[48;2;227;232;240m▀\033[38;2;226;232;240m\033[48;2;224;230;239m▀\033[38;2;223;230;238m\033[48;2;221;228;237m▀\033[38;2;220;227;236m\033[48;2;218;225;235m▀\033[38;2;217;225;234m\033[48;2;215;223;233m▀\033[38;2;214;222;232m\033[48;2;212;220;231m▀\033[38;2;211;220;230m\033[48;2;208;217;228m▀\033[38;2;207;215;226m\033[48;2;209;218;229m▀\033[38;2;215;224;236m\033[48;2;209;219;233m▀\033[0m\033[38;2;188;197;211m▀\033[0m  "
  printf '%b\n' "         \033[38;2;34;126;243m▀\033[38;2;34;130;255m▀\033[38;2;30;122;244m\033[48;2;29;121;244m▀\033[38;2;27;116;235m\033[48;2;28;124;255m▀\033[38;2;26;114;235m\033[48;2;26;117;245m▀\033[38;2;24;112;234m\033[48;2;23;111;235m▀\033[38;2;22;109;232m\033[48;2;21;108;232m▀\033[38;2;21;113;245m\033[48;2;19;107;236m▀\033[38;2;18;105;232m\033[48;2;17;103;230m▀\033[0m \033[38;2;224;228;236m\033[48;2;216;222;231m▀\033[38;2;237;242;249m\033[48;2;244;250;255m▀\033[38;2;228;233;240m\033[48;2;243;249;255m▀\033[38;2;226;232;239m\033[48;2;236;243;251m▀\033[38;2;224;231;239m\033[48;2;224;231;239m▀\033[38;2;222;228;237m\033[48;2;219;226;235m▀\033[38;2;219;226;235m\033[48;2;216;224;233m▀\033[38;2;216;223;233m\033[48;2;212;220;230m▀\033[38;2;213;221;231m\033[48;2;210;218;229m▀\033[38;2;208;217;228m\033[48;2;211;220;231m▀\033[38;2;207;217;228m\033[48;2;221;231;245m▀\033[38;2;220;230;244m\033[48;2;181;191;206m▀\033[0m\033[38;2;175;185;201m▀\033[0m   "
  printf '%b\n' "            \033[38;2;26;117;241m▀\033[38;2;23;113;240m▀\033[38;2;21;109;236m▀\033[38;2;20;110;240m▀\033[38;2;19;111;247m▀\033[38;2;15;101;229m▀\033[0m   \033[38;2;202;209;220m▀\033[38;2;211;218;228m▀\033[38;2;216;223;233m▀\033[38;2;227;235;245m\033[48;2;189;199;212m▀\033[38;2;225;233;243m\033[48;2;193;202;215m▀\033[38;2;221;229;241m\033[48;2;193;203;216m▀\033[38;2;218;227;239m\033[48;2;185;195;209m▀\033[0m\033[38;2;203;212;226m▀\033[38;2;177;187;203m▀\033[0m     "
  echo ""
}

# Parse options
while [[ $# -gt 0 ]]; do
  case "$1" in
    --interactive|-i)
      shift
      exec "$SCRIPT_DIR/tui-installer.sh" "$@"
      ;;
    --check)
      ACTION="check"
      shift
      ;;
    --check-update|--check-updates)
      ACTION="check_update"
      shift
      ;;
    --update)
      shift
      exec "$SCRIPT_DIR/update.sh" "$@"
      ;;
    --no-update-check)
      CHECK_UPDATES=false
      shift
      ;;
    --all|--full|--yes|-y)
      # Accepted for compatibility with top-level install.sh (non-interactive by default here)
      shift
      ;;
    --profile)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      PROFILE="$2"
      shift 2
      ;;
    --profile=*)
      PROFILE="${1#*=}"
      shift
      ;;
    --preset)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      PRESET="$2"
      shift 2
      ;;
    --preset=*)
      PRESET="${1#*=}"
      shift
      ;;
    --with)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      WITH_IDS+=("$2")
      shift 2
      ;;
    --with=*)
      WITH_IDS+=("${1#*=}")
      shift
      ;;
    --without)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      WITHOUT_IDS+=("$2")
      shift 2
      ;;
    --without=*)
      WITHOUT_IDS+=("${1#*=}")
      shift
      ;;
    --with-liquid-glass)
      WITH_IDS+=("liquid-glass")
      shift
      ;;
    --no-extensions)
      APPLY_EXTENSIONS=false
      shift
      ;;
    --appearance)
      APPLY_APPEARANCE=true
      TRAFFIC_LIGHTS_ONLY=false
      shift
      ;;
    --traffic-lights)
      APPLY_APPEARANCE=true
      TRAFFIC_LIGHTS_ONLY=true
      shift
      ;;
    --no-appearance|--no-traffic-lights)
      APPLY_APPEARANCE=false
      TRAFFIC_LIGHTS_ONLY=false
      shift
      ;;
    --mode)
      [ $# -ge 2 ] || { log_error "Option $1 requires an argument"; exit 1; }
      APPEARANCE_MODE="$2"
      MODE_EXPLICIT=true
      shift 2
      ;;
    --mode=*)
      APPEARANCE_MODE="${1#*=}"
      MODE_EXPLICIT=true
      shift
      ;;
    --wallpaper)
      APPLY_WALLPAPER=true
      shift
      ;;
    --extensions)
      APPLY_EXTENSIONS=true
      shift
      ;;
    --dock-only)
      DOCK_ONLY=true
      APPLY_APPEARANCE=false
      shift
      ;;
    --with-magic-lamp)
      WITH_IDS+=("magic-lamp")
      shift
      ;;
    --with-wobbly)
      WITH_IDS+=("wobbly")
      shift
      ;;
    --with-cube)
      WITH_IDS+=("cube")
      shift
      ;;
    --cursors-only)
      CURSORS_ONLY=true
      APPLY_APPEARANCE=false
      APPLY_WALLPAPER=false
      APPLY_EXTENSIONS=false
      shift
      ;;
    --backup)
      DO_BACKUP=true
      shift
      ;;
    --no-backup)
      DO_BACKUP=false
      shift
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --help|-h)
      print_banner
      echo "Usage: $0 [OPTIONS]"
      echo ""
      echo "Options:"
      echo "  -i, --interactive      Run interactive terminal customization wizard (TUI)"
      echo "      --check            Run environment and GNOME compatibility checks"
      echo "      --check-update     Check official GitHub releases for newer version"
      echo "      --update           Download, verify SHA-256, and update macKali"
      echo "      --no-update-check  Disable automatic online release update checks"
      echo "      --profile NAME     Install profile [default: default]"
      echo "      --with ID          Turn a component on (e.g. liquid-glass, wobbly, cube)"
      echo "      --without ID       Turn a component off (e.g. dock, blur, control-center)"
      echo "      --with-liquid-glass Same as --with liquid-glass"
      echo "      --no-extensions    Skip GNOME extensions entirely"
      echo "      --preset NAME      [deprecated] v1 presets; v2 always uses the profile"
      echo "      --appearance       Apply macOS appearance (color-scheme, window buttons, wallpapers)"
      echo "      --traffic-lights   Apply only macOS circular traffic light window controls"
      echo "      --mode [dark|light] Set appearance color mode [default: dark]"
      echo "      --wallpaper        Apply bundled 4K macOS Light & Dark wallpapers"
      echo "      --extensions       Configure GNOME extensions (on by default in v2)"
      echo "      --dock-only        Install and configure only the dock (GlideDock)"
      echo "      --with-magic-lamp  [deprecated] Same as --with magic-lamp (on by default)"
      echo "      --with-wobbly      [deprecated] Same as --with wobbly"
      echo "      --with-cube        [deprecated] Same as --with cube"
      echo "      --cursors-only     Install only the MacTahoe cursor theme"
      echo "      --backup           Create a timestamped backup before installation [default]"
      echo "      --no-backup        Skip automatic desktop backup before installation"
      echo "      --dry-run          Preview installation operations without modifying system"
      echo "  -h, --help             Show this help message"
      exit 0
      ;;
    *)
      echo "Unknown option: $1. Run with --help for usage."
      exit 1
      ;;
  esac
done

print_banner
check_not_root

# Handle --check-update
if [ "$ACTION" = "check_update" ]; then
  check_for_updates 6 "check"
  exit 0
fi

# Run non-blocking update check notification if enabled
if [ "$CHECK_UPDATES" = true ] && [ "$ACTION" != "check" ]; then
  check_for_updates 2 "notify"
fi

# Handle --check
if [ "$ACTION" = "check" ]; then
  exec "$SCRIPT_DIR/compat-check.sh"
fi

# Detect environment
log_step "Detecting Environment..."
detect_os
detect_de
detect_gnome_version
detect_session_type
echo "  Detected OS:     $OS_NAME"
echo "  Desktop:         $DE_NAME"
echo "  GNOME Version:   $GNOME_VERSION"
echo "  Session Type:    $SESSION_TYPE"
echo ""

# Validate required CLI tools before making any modifications or backups
if ! has_cmd jq || ! has_cmd curl; then
  missing_deps=()
  has_cmd curl || missing_deps+=("curl")
  has_cmd jq || missing_deps+=("jq")
  log_error "Missing required tool(s): ${missing_deps[*]}"
  if has_cmd dnf; then
    log_warn "Install with: sudo dnf install -y ${missing_deps[*]}"
  elif has_cmd pacman; then
    log_warn "Install with: sudo pacman -S --noconfirm ${missing_deps[*]}"
  else
    log_warn "Install with: sudo apt install -y ${missing_deps[*]}"
  fi
  exit 1
fi
PROFILE_FILE="$REPO_ROOT/profiles/$PROFILE.json"
if [ ! -f "$PROFILE_FILE" ]; then
  log_error "Profile '$PROFILE' not found at $PROFILE_FILE"
  exit 1
fi

if [ -n "$PRESET" ]; then
  case "$PRESET" in
    minimal|balanced|full)
      log_warn "--preset is deprecated: macKali v2 has one profile with everything on except Liquid Glass."
      log_warn "Installing the '$PROFILE' profile. Use --with / --without to change components."
      ;;
    *)
      log_error "Preset '$PRESET' not found (v1 presets were minimal, balanced, full)"
      exit 1
      ;;
  esac
fi

for cid in "${WITH_IDS[@]}" "${WITHOUT_IDS[@]}"; do
  if ! jq -e --arg c "$cid" '.components | map(.id) | index($c)' "$PROFILE_FILE" >/dev/null; then
    log_error "Unknown component '$cid'. Components: $(jq -r '[.components[].id] | join(", ")' "$PROFILE_FILE")"
    exit 1
  fi
done

# Is a component on? Profile default, then --with, then --without (last word wins)
component_on() {
  local id="$1" state c
  state="$(jq -r --arg c "$id" '.components[] | select(.id == $c) | .default' "$PROFILE_FILE")"
  for c in "${WITH_IDS[@]}"; do [ "$c" = "$id" ] && state=true; done
  for c in "${WITHOUT_IDS[@]}"; do [ "$c" = "$id" ] && state=false; done
  [ "$state" = true ]
}

# Handle backup
if [ "$DO_BACKUP" = true ]; then
  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would create backup via scripts/backup.sh"
  else
    if ! "$SCRIPT_DIR/backup.sh"; then
      log_error "Backup creation failed. Aborting installation to protect existing desktop settings."
      exit 1
    fi
    echo ""
  fi
fi

log_step "Profile: $(jq -r '.name' "$PROFILE_FILE")"
echo "  $(jq -r '.description' "$PROFILE_FILE")"
echo ""
echo "------------------------------------------------------------"
echo "Components:"
while IFS=$'\t' read -r cid csummary; do
  if component_on "$cid"; then
    echo "  [x] $cid: $csummary"
  else
    echo "  [ ] $cid: $csummary"
  fi
done < <(jq -r '.components[] | [.id, .summary] | @tsv' "$PROFILE_FILE")
echo "------------------------------------------------------------"
echo ""

if [ "$CURSORS_ONLY" = true ]; then
  APPLY_APPEARANCE=false
  APPLY_EXTENSIONS=false
fi
component_on appearance || APPLY_APPEARANCE=false

# 1. Install Cursors
if [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on cursors; then
  log_step "Installing MacTahoe Cursor Theme..."
  CUR_CMD=("$SCRIPT_DIR/providers/mactahoe-provider.sh" "--install" "--cursors")
  [ "$DRY_RUN" = true ] && CUR_CMD+=("--dry-run")
  if ! "${CUR_CMD[@]}"; then
    log_warn "MacTahoe cursors failed; installing the bundled WhiteSur cursors instead."
    [ "$DRY_RUN" = true ] || "$REPO_ROOT/themes/cursors/install.sh"
  fi
fi

# 2. Install SF fonts, sounds and wallpapers locally
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on apple-assets; then
  echo ""
  log_step "Installing Apple fonts, sounds and wallpapers for this user..."
  AA_CMD=("$SCRIPT_DIR/providers/apple-assets-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && AA_CMD+=("--dry-run")
  "${AA_CMD[@]}" || log_warn "Apple assets were skipped; macKali continues with open fallbacks."
fi

# 2b. Apply bundled wallpaper if requested
if [ "$APPLY_WALLPAPER" = true ]; then
  echo ""
  log_step "Applying macOS 4K Wallpapers..."
  if [ "$DRY_RUN" = true ]; then
    "$SCRIPT_DIR/providers/wallpaper-provider.sh" --bundled --dry-run
  else
    "$SCRIPT_DIR/providers/wallpaper-provider.sh" --bundled
  fi
fi

# 3. Apply Appearance Settings & Circular Traffic Lights
if [ "$APPLY_APPEARANCE" = true ] && [ "$CURSORS_ONLY" != true ]; then
  echo ""
  log_step "Configuring macOS Appearance & Circular Traffic Lights..."
  if [ "$TRAFFIC_LIGHTS_ONLY" = true ]; then
    TL_CMD=("$SCRIPT_DIR/appearance.sh" "--traffic-lights")
    [ "$MODE_EXPLICIT" = true ] && TL_CMD+=("--mode" "$APPEARANCE_MODE")
    if [ "$DRY_RUN" = true ]; then
      "${TL_CMD[@]}" --preview
    else
      "${TL_CMD[@]}" --yes
    fi
  else
    PRESET_NAME="mactahoe-dark"
    [ "$APPEARANCE_MODE" = "light" ] && PRESET_NAME="mactahoe-light"
    # Ensure GNOME User Themes is installed rootlessly on fresh Ubuntu/Fedora so the MacTahoe Shell theme applies
    if [ "$APPLY_EXTENSIONS" = true ]; then
      UT_CMD=("$SCRIPT_DIR/extensions-manager.sh" "--ensure-user-theme")
      [ "$DRY_RUN" = true ] && UT_CMD+=("--dry-run")
      "${UT_CMD[@]}" || true
    fi
    MT_CMD=("$SCRIPT_DIR/providers/mactahoe-provider.sh" "--install" "--gtk" "--icons" "--overlay" "--firefox")
    [ "$DRY_RUN" = true ] && MT_CMD+=("--dry-run")
    "${MT_CMD[@]}" || log_warn "Some MacTahoe parts failed to install; the appearance step uses what is available."
    if [ "$DRY_RUN" = true ]; then
      "$SCRIPT_DIR/appearance.sh" --preset "$PRESET_NAME" --preview
    else
      "$SCRIPT_DIR/appearance.sh" --preset "$PRESET_NAME" --yes
    fi
    # If the user explicitly passed --wallpaper, re-apply the bundled pair after preset application
    if [ "$APPLY_WALLPAPER" = true ]; then
      if [ "$DRY_RUN" = true ]; then
        "$SCRIPT_DIR/providers/wallpaper-provider.sh" --bundled --dry-run
      else
        "$SCRIPT_DIR/providers/wallpaper-provider.sh" --bundled
      fi
    fi
  fi
fi

# 3a. mackalid: keeps the MacTahoe themes and libadwaita CSS in step with light/dark
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && [ "$APPLY_APPEARANCE" = true ]; then
  MD_CMD=("$SCRIPT_DIR/providers/mackalid-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && MD_CMD+=("--dry-run")
  "${MD_CMD[@]}" || log_warn "mackalid skipped; switch light/dark themes from Control Center instead."
fi

# 3b. Menu-bar logo, derived locally from the Kali emblem installed on this machine
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on menubar; then
  LOGO_CMD=("$SCRIPT_DIR/providers/logo-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && LOGO_CMD+=("--dry-run")
  "${LOGO_CMD[@]}" || log_warn "Menu-bar logo skipped; the menu bar uses a generic icon."
fi

# 4. GNOME extensions from the profile (dock, blur, Control Center, corners, animations)
if [ "$DOCK_ONLY" = true ] || [ "$APPLY_EXTENSIONS" = true ]; then
  echo ""
  log_step "Applying profile extensions ($PROFILE)..."
  EXT_CMD=("$SCRIPT_DIR/extensions-manager.sh" "--profile" "$PROFILE")
  [ "$DRY_RUN" = true ] && EXT_CMD+=("--dry-run")
  if [ "$DOCK_ONLY" = true ]; then
    while IFS= read -r cid; do
      [ "$cid" = "dock" ] || EXT_CMD+=("--without" "$cid")
    done < <(jq -r '.components[] | select(.kind == "extension" or .kind == "option") | .id' "$PROFILE_FILE")
  else
    for cid in "${WITH_IDS[@]}"; do EXT_CMD+=("--with" "$cid"); done
    for cid in "${WITHOUT_IDS[@]}"; do EXT_CMD+=("--without" "$cid"); done
  fi
  "${EXT_CMD[@]}"
fi

# 5. Quick Look: Files previews the selected file with Space when GNOME Sushi is installed.
#    macKali stays rootless, so it only checks and tells you the one command if it is missing.
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on quick-look; then
  echo ""
  log_step "Checking Quick Look (GNOME Sushi)..."
  # gnome-sushi installs /usr/bin/sushi (MACKALI_SUSHI_BIN lets the tests pretend it is missing)
  if command -v "${MACKALI_SUSHI_BIN:-sushi}" >/dev/null 2>&1; then
    log_success "Quick Look is ready: select a file in Files and press Space."
  else
    log_warn "Quick Look needs GNOME Sushi. Install it with: sudo apt install gnome-sushi"
  fi
fi

# 6. Login screen (opt-in): built as this user, then one sudo copy with a backup of the original
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on gdm; then
  echo ""
  log_step "Installing the macKali login screen (asks for your password once)..."
  GDM_CMD=("$SCRIPT_DIR/providers/gdm-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && GDM_CMD+=("--dry-run")
  "${GDM_CMD[@]}" || log_warn "Login screen skipped; the rest of macKali is installed."
fi

# 7. ⌘ shortcuts (opt-in): Super acts as Cmd via keyd; physical Ctrl+C stays intact
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on cmd-shortcuts; then
  echo ""
  log_step "Enabling macKali ⌘ shortcuts (asks for your password once)..."
  CMD_SC=("$SCRIPT_DIR/providers/cmd-shortcuts-provider.sh" "--install")
  [ "$DRY_RUN" = true ] && CMD_SC+=("--dry-run")
  "${CMD_SC[@]}" || log_warn "⌘ shortcuts skipped; the rest of macKali is installed."
fi

# 8. GNOME Terminal macOS profile (rootless): dedicated profile synced with Light/Dark
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && component_on terminal-profile; then
  echo ""
  log_step "Installing macKali GNOME Terminal profile..."
  TERM_CMD=("$SCRIPT_DIR/providers/terminal-provider.sh" "--install" "--mode" "follow")
  [ "$DRY_RUN" = true ] && TERM_CMD+=("--dry-run")
  "${TERM_CMD[@]}" || log_warn "GNOME Terminal profile skipped; the rest of macKali is installed."
fi

# 9. Native local Wi-Fi file sharing (opt-in, rootless, SHA-256 verified)
if [ "$CURSORS_ONLY" != true ] && [ "$TRAFFIC_LIGHTS_ONLY" != true ] && [ "$DOCK_ONLY" != true ] && [ -x "$SCRIPT_DIR/providers/airdrop-provider.sh" ]; then
  if component_on quick-share; then
    echo ""
    log_step "Installing Quick Share for Android (RQuickShare)..."
    QS_CMD=("$SCRIPT_DIR/providers/airdrop-provider.sh" "--install" "--backend" "rquickshare")
    [ "$DRY_RUN" = true ] && QS_CMD+=("--dry-run")
    "${QS_CMD[@]}" || log_warn "Quick Share skipped; install anytime from macKali Settings -> General."
  fi
  if component_on localsend; then
    echo ""
    log_step "Installing LocalSend (iPhone & all devices)..."
    LS_CMD=("$SCRIPT_DIR/providers/airdrop-provider.sh" "--install" "--backend" "localsend")
    [ "$DRY_RUN" = true ] && LS_CMD+=("--dry-run")
    "${LS_CMD[@]}" || log_warn "LocalSend skipped; install anytime from macKali Settings -> General."
  fi
fi

echo ""
log_success "macKali installation tasks completed!"
if [ "$DRY_RUN" != true ]; then
  if [ -n "${XDG_CURRENT_DESKTOP:-}" ] && [[ "${XDG_CURRENT_DESKTOP,,}" != *gnome* ]]; then
    echo ""
    log_warn "Detected desktop session '${XDG_CURRENT_DESKTOP}'. macKali is built for Linux GNOME — switch to a GNOME session at login for Dynamic Island, GlideDock, and circular traffic lights."
  fi
  if [ ! -d "/usr/share/gnome-shell/extensions/user-theme@gnome-shell-extensions.gcampax.github.com" ] \
    && [ ! -d "$HOME/.local/share/gnome-shell/extensions/user-theme@gnome-shell-extensions.gcampax.github.com" ]; then
    echo ""
    if command -v dnf >/dev/null 2>&1; then
      log_warn "GNOME User Themes extension is not installed (needed for the macOS Shell theme). Install it with: sudo dnf install gnome-shell-extension-user-theme && gnome-extensions enable user-theme@gnome-shell-extensions.gcampax.github.com"
    elif command -v pacman >/dev/null 2>&1; then
      log_warn "GNOME User Themes extension is not installed (needed for the macOS Shell theme). Install it with: sudo pacman -S gnome-shell-extensions && gnome-extensions enable user-theme@gnome-shell-extensions.gcampax.github.com"
    else
      log_warn "GNOME User Themes extension is not installed (needed for the macOS Shell theme). Install it with: sudo apt install gnome-shell-extensions && gnome-extensions enable user-theme@gnome-shell-extensions.gcampax.github.com"
    fi
  fi
  echo ""
  echo "Important — finish applying to every app:"
  echo "  1. Log out and log back in once so GNOME Shell loads the extensions and menu bar."
  echo "  2. Close and reopen running apps (Terminal, Firefox, Files, etc.) so circular traffic lights and GTK3/GTK4 themes apply everywhere."
fi
echo ""
echo "Next Steps:"
if [ -x "$HOME/.local/bin/mackali-settings" ] && [[ ":${PATH}:" != *":$HOME/.local/bin:"* ]]; then
  echo "  - Open macKali Settings:   ~/.local/bin/mackali-settings (or launch from the app grid)"
else
  echo "  - Open macKali Settings:   mackali-settings"
fi
echo "  - Check extension status:  ./scripts/extensions-manager.sh --status"
echo "  - Check appearance status: ./scripts/appearance.sh --status"
echo "  - Restore desktop anytime: ./scripts/restore.sh"
echo "  - Full scoped uninstall:   ./scripts/uninstall.sh"
echo "  - Emergency safe recovery: See docs/troubleshooting.md"
