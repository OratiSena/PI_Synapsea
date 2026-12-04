(function () {
  "use strict";

  const serviceId = "68935e11-7750-489e-b404-c3cb8c3ed601";
  const identityId = "68935e11-7750-489e-b404-c3cb8c3ed602";
  const tokenId = "68935e11-7750-489e-b404-c3cb8c3ed603";

  async function choose() {
    if (!navigator.bluetooth?.requestDevice) {
      throw new Error("A busca Bluetooth não está disponível neste navegador. Use o ID da placa.");
    }
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [serviceId] }] });
    try {
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(serviceId);
      const identity = await service.getCharacteristic(identityId);
      const value = JSON.parse(new TextDecoder().decode(await identity.readValue()));
      if (typeof value?.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value.id) ||
          !["thermal", "cardio"].includes(value?.kind)) {
        throw new Error("A placa retornou uma identificação inválida.");
      }
      const credential = await service.getCharacteristic(tokenId);
      if (!credential.properties.write || typeof credential.writeValueWithResponse !== "function") {
        throw new Error("A placa não aceita configuração por Bluetooth.");
      }
      return {
        id: value.id,
        kind: value.kind,
        configure: (token) => credential.writeValueWithResponse(new TextEncoder().encode(token)),
        disconnect: () => device.gatt.disconnect()
      };
    } catch (error) {
      device.gatt?.disconnect();
      throw error;
    }
  }

  window.SynapseaBluetooth = { choose };
})();
