#pragma once

// PCB Rev.C conforme SYNAPSEA_Pinagem_Termica_Benafle.txt.
#define ENABLE_TOUCH 0
#define ENABLE_NAV_BUTTON 0
constexpr int SENSOR_CORE = 1, NETWORK_CORE = 0;

constexpr int TFT_MOSI=11, TFT_SCLK=12, TFT_MISO=13, TFT_CS=14;
constexpr int TFT_DC=47, TFT_RST=39, TOUCH_CS=42, BTN_NAV=48, PWR_SW=8;
