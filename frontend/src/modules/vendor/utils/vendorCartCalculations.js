import { getFreeDeliveryRule, computeSupplierDelivery } from "../../../../../shared/freeDelivery.mjs";

export const parseSupplierInfo = (facilityName, phoneFromItem) => {
  let name = facilityName || "";
  let phone = phoneFromItem || "";

  // Find and strip any 10-digit phone number from the name
  const match = name.match(/\b\d{10}\b/);
  if (match) {
    if (!phone) phone = match[0];
    name = name.replace(match[0], "").trim();
  } else {
    const shortMatch = name.match(/\b\d{4,9}\b/);
    if (shortMatch) {
      if (!phone) phone = shortMatch[0];
      name = name.replace(shortMatch[0], "").trim();
    }
  }

  name = name.replace(/\s+/g, " ").trim();
  return { name, phone };
};

/**
 * Platform fee for one supplier order. Mirrors backend/src/utils/b2bPlatformFee.js
 * (computePlatformFee) for display only; the server recalculates and charges.
 * rule: { type: 'PERCENTAGE' | 'FLAT' | 'NONE', value, minFee, maxFee }
 */
export const computePlatformFee = (goodsSubtotal, rule) => {
  const subtotal = Number(goodsSubtotal) > 0 ? Number(goodsSubtotal) : 0;
  if (!rule || rule.type === "NONE" || subtotal <= 0) return 0;

  const value = Number(rule.value) > 0 ? Number(rule.value) : 0;
  let fee = rule.type === "FLAT" ? value : (subtotal * value) / 100;
  if (fee <= 0) return 0;

  const min = Number(rule.minFee) > 0 ? Number(rule.minFee) : 0;
  const hasMax =
    rule.maxFee !== null && rule.maxFee !== undefined && rule.maxFee !== "";
  if (min > 0 && fee < min) fee = min;
  if (hasMax && Number(rule.maxFee) >= 0 && fee > Number(rule.maxFee)) {
    fee = Number(rule.maxFee);
  }
  return Math.round(fee * 100) / 100;
};

export const calculateVendorCart = (cart, materials) => {
  let subTotal = 0;
  let gstTotal = 0;
  const supplierGroups = {};
  const items = [];

  Object.entries(cart || {}).forEach(([id, qty]) => {
    if (qty > 0) {
      const item = (materials || []).find((m) => m._id === id);
      if (item) {
        const originalWholesale = item.wholesaleRate || item.price || 0;
        const gstPercent = item.gst !== undefined ? item.gst : 18;
        const finalPriceOriginal = item.price || 0;

        const hasBulkDiscount =
          item.bulkThreshold > 0 &&
          qty >= item.bulkThreshold &&
          item.bulkDiscount > 0;
        const wholesaleRate = hasBulkDiscount
          ? originalWholesale - (originalWholesale * item.bulkDiscount) / 100
          : originalWholesale;

        const finalPrice = hasBulkDiscount
          ? finalPriceOriginal - (finalPriceOriginal * item.bulkDiscount) / 100
          : finalPriceOriginal;

        const gstAmount = (wholesaleRate * gstPercent) / 100;
        const basePriceWithGst = wholesaleRate + gstAmount;

        const itemWholesaleTotal = wholesaleRate * qty;
        const itemGstTotal = gstAmount * qty;
        const itemTotalFinal = basePriceWithGst * qty;

        const itemData = {
          ...item,
          qty,
          wholesaleRate,
          totalPrice: itemTotalFinal,
          gstAmount: itemGstTotal,
          materialId: id,
          quantity: qty,
          price: finalPrice,
          basePrice: basePriceWithGst,
          originalWholesale: originalWholesale,
          bulkDiscount: item.bulkDiscount || 0,
          bulkThreshold: item.bulkThreshold || 0,
          hasBulkDiscount: hasBulkDiscount,
        };

        subTotal += itemWholesaleTotal;
        gstTotal += itemGstTotal;
        items.push(itemData);

        const sId = item.supplierId || "default-supplier";
        // The supplier zone's own delivery charge. (`deliveryCharges` on older catalog rows already folds in a
        // ₹50 default for products with a free-delivery minimum, which must not apply to products without one.)
        const zoneDelivery = Number(item.zoneDeliveryCharge ?? item.deliveryCharges) || 0;

        if (!supplierGroups[sId]) {
          const parsedInfo = parseSupplierInfo(
            item.supplierFacilityName,
            item.supplierPhone,
          );
          supplierGroups[sId] = {
            supplierId: sId,
            supplierName: parsedInfo.name || "Supplier Facility",
            supplierPhone: parsedInfo.phone || "",
            nextDeliveryDate:
              item.nextDeliveryDate ||
              item.deliveryFrequency ||
              "Daily, On-Demand",
            deliveryFrequency: item.deliveryFrequency || "Daily, On-Demand",
            items: [],
            subTotal: 0,
            gstTotal: 0,
            totalAmount: 0,
            zoneDeliveryCharge: zoneDelivery,
            deliveryLines: [],
            platformFeeRule: item.platformFeeRule || null,
            platformFeeLabel: item.platformFeeLabel || "",
            payableToSupplier: 0,
          };
        } else if (zoneDelivery > supplierGroups[sId].zoneDeliveryCharge) {
          supplierGroups[sId].zoneDeliveryCharge = zoneDelivery;
        }

        // Free delivery is judged on this product alone: its own amount (after bulk discount, before GST),
        // its own quantity and its own rule. Same function the server uses when the order is placed.
        supplierGroups[sId].deliveryLines.push({
          materialId: id,
          name: item.name,
          rule: getFreeDeliveryRule(item),
          amount: itemWholesaleTotal,
          quantity: qty,
        });

        supplierGroups[sId].items.push(itemData);
        supplierGroups[sId].subTotal += itemWholesaleTotal;
        supplierGroups[sId].gstTotal += itemGstTotal;
        supplierGroups[sId].totalAmount += itemTotalFinal;
      }
    }
  });

  let deliveryTotal = 0;
  let finalPlatformFeeTotal = 0;
  Object.values(supplierGroups).forEach((group) => {
    const delivery = computeSupplierDelivery(
      group.deliveryLines,
      group.zoneDeliveryCharge,
    );
    const deliveryFee = delivery.deliveryCharge;
    deliveryTotal += deliveryFee;

    // Each product line says whether it ships free, what it still needs and what it is charged.
    group.deliveryLines = delivery.lines;
    const byId = {};
    delivery.lines.forEach((l) => {
      byId[l.materialId] = l;
    });
    group.items.forEach((it) => {
      it.freeDelivery = byId[it.materialId] || null;
    });
    group.isFreeDelivery = deliveryFee === 0;
    group.effectiveDeliveryFee = deliveryFee;
    group.payableToSupplier = group.subTotal + group.gstTotal + deliveryFee;

    // Charged once per supplier order, on goods value excl. GST & delivery
    group.platformFeeFinal = computePlatformFee(
      group.subTotal,
      group.platformFeeRule,
    );
    finalPlatformFeeTotal += group.platformFeeFinal;
  });

  const calculatedGrandTotal =
    subTotal + gstTotal + finalPlatformFeeTotal + deliveryTotal;
  const totalPayableToSuppliers = subTotal + gstTotal + deliveryTotal;

  return {
    itemSubtotal: subTotal,
    totalGst: gstTotal,
    totalDeliveryCharges: deliveryTotal,
    grandTotal: calculatedGrandTotal,
    payableToSupplier: totalPayableToSuppliers,
    totalPlatformFee: Math.round(finalPlatformFeeTotal * 100) / 100,
    orderItems: items,
    groupedCarts: Object.values(supplierGroups),
  };
};

