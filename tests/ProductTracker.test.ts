import { describe, it, expect, beforeEach } from "vitest";
import { Cl } from "@stacks/transactions";

type Product = {
	materialHash: Uint8Array;
	origin: string;
	certifications: string[];
	transformations: Array<{ stage: string; timestamp: number; actor: string }>;
	status: string;
	metadata: string;
};

type Result<T> = { ok: boolean; value: T };

class ProductTrackerMock {
	state: {
		productCounter: number;
		maxProducts: number;
		authorityContract: string | null;
		products: Map<number, Product>;
		productsByHash: Map<string, { productId: number }>;
	} = {
		productCounter: 0,
		maxProducts: 10000,
		authorityContract: null,
		products: new Map(),
		productsByHash: new Map(),
	};
	blockHeight: number = 0;
	caller: string = "ST1TEST";
	authorities: Set<string> = new Set(["ST1TEST"]);

	reset() {
		this.state = {
			productCounter: 0,
			maxProducts: 10000,
			authorityContract: null,
			products: new Map(),
			productsByHash: new Map(),
		};
		this.blockHeight = 0;
		this.caller = "ST1TEST";
		this.authorities = new Set(["ST1TEST"]);
	}

	setAuthorityContract(contractPrincipal: string): Result<boolean> {
		if (contractPrincipal === "SP000000000000000000002Q6VF78")
			return { ok: false, value: false };
		if (this.state.authorityContract !== null)
			return { ok: false, value: false };
		this.state.authorityContract = contractPrincipal;
		return { ok: true, value: true };
	}

	registerProduct(
		materialHash: Uint8Array,
		origin: string,
		certifications: string[],
		initialStage: string,
		metadata: string
	): Result<number> {
		if (this.state.productCounter >= this.state.maxProducts)
			return { ok: false, value: 107 };
		if (materialHash.length === 0) return { ok: false, value: 102 };
		if (initialStage.length === 0 || initialStage.length > 50)
			return { ok: false, value: 103 };
		if (metadata.length > 200) return { ok: false, value: 110 };
		if (
			this.state.productsByHash.has(Buffer.from(materialHash).toString("hex"))
		)
			return { ok: false, value: 109 };
		if (!this.state.authorityContract) return { ok: false, value: 100 };
		const productId = this.state.productCounter;
		this.state.products.set(productId, {
			materialHash,
			origin,
			certifications,
			transformations: [
				{
					stage: initialStage,
					timestamp: this.blockHeight,
					actor: this.caller,
				},
			],
			status: "active",
			metadata,
		});
		this.state.productsByHash.set(Buffer.from(materialHash).toString("hex"), {
			productId,
		});
		this.state.productCounter++;
		return { ok: true, value: productId };
	}

	addTransformation(
		productId: number,
		stage: string,
		metadata: string
	): Result<boolean> {
		const product = this.state.products.get(productId);
		if (!product) return { ok: false, value: false };
		if (!this.state.authorityContract) return { ok: false, value: false };
		if (stage.length === 0 || stage.length > 50)
			return { ok: false, value: false };
		if (metadata.length > 200) return { ok: false, value: false };
		if (product.transformations.length >= 20)
			return { ok: false, value: false };
		const updatedProduct = {
			...product,
			transformations: [
				...product.transformations,
				{ stage, timestamp: this.blockHeight, actor: this.caller },
			],
			metadata,
		};
		this.state.products.set(productId, updatedProduct);
		return { ok: true, value: true };
	}

	updateStatus(productId: number, newStatus: string): Result<boolean> {
		const product = this.state.products.get(productId);
		if (!product) return { ok: false, value: false };
		if (!this.state.authorityContract) return { ok: false, value: false };
		if (!["active", "completed", "cancelled"].includes(newStatus))
			return { ok: false, value: false };
		this.state.products.set(productId, { ...product, status: newStatus });
		return { ok: true, value: true };
	}

	getProduct(productId: number): Product | null {
		return this.state.products.get(productId) || null;
	}

	getProductByHash(materialHash: Uint8Array): Result<Product | null> {
		const entry = this.state.productsByHash.get(
			Buffer.from(materialHash).toString("hex")
		);
		if (!entry) return { ok: false, value: null };
		return {
			ok: true,
			value: this.state.products.get(entry.productId) || null,
		};
	}

	getProductCount(): Result<number> {
		return { ok: true, value: this.state.productCounter };
	}
}

describe("ProductTracker", () => {
	let contract: ProductTrackerMock;

	beforeEach(() => {
		contract = new ProductTrackerMock();
		contract.reset();
	});

	it("registers a product successfully", () => {
		contract.setAuthorityContract("ST2TEST");
		const hash = new Uint8Array([1, 2, 3]);
		const result = contract.registerProduct(
			hash,
			"FarmA",
			["organic"],
			"harvested",
			"Batch 001"
		);
		expect(result.ok).toBe(true);
		expect(result.value).toBe(0);
		const product = contract.getProduct(0);
		expect(product?.materialHash).toEqual(hash);
		expect(product?.origin).toBe("FarmA");
		expect(product?.certifications).toEqual(["organic"]);
		expect(product?.transformations).toEqual([
			{ stage: "harvested", timestamp: 0, actor: "ST1TEST" },
		]);
		expect(product?.status).toBe("active");
		expect(product?.metadata).toBe("Batch 001");
	});

	it("rejects duplicate product hash", () => {
		contract.setAuthorityContract("ST2TEST");
		const hash = new Uint8Array([1, 2, 3]);
		contract.registerProduct(
			hash,
			"FarmA",
			["organic"],
			"harvested",
			"Batch 001"
		);
		const result = contract.registerProduct(
			hash,
			"FarmB",
			["fair-trade"],
			"processed",
			"Batch 002"
		);
		expect(result.ok).toBe(false);
		expect(result.value).toBe(109);
	});

	it("adds transformation successfully", () => {
		contract.setAuthorityContract("ST2TEST");
		const hash = new Uint8Array([1, 2, 3]);
		contract.registerProduct(
			hash,
			"FarmA",
			["organic"],
			"harvested",
			"Batch 001"
		);
		const result = contract.addTransformation(
			0,
			"processed",
			"Batch 001 Processed"
		);
		expect(result.ok).toBe(true);
		expect(result.value).toBe(true);
		const product = contract.getProduct(0);
		expect(product?.transformations.length).toBe(2);
		expect(product?.transformations[1]).toEqual({
			stage: "processed",
			timestamp: 0,
			actor: "ST1TEST",
		});
		expect(product?.metadata).toBe("Batch 001 Processed");
	});

	it("rejects transformation for non-existent product", () => {
		contract.setAuthorityContract("ST2TEST");
		const result = contract.addTransformation(99, "processed", "Batch 001");
		expect(result.ok).toBe(false);
		expect(result.value).toBe(false);
	});

	it("updates status successfully", () => {
		contract.setAuthorityContract("ST2TEST");
		const hash = new Uint8Array([1, 2, 3]);
		contract.registerProduct(
			hash,
			"FarmA",
			["organic"],
			"harvested",
			"Batch 001"
		);
		const result = contract.updateStatus(0, "completed");
		expect(result.ok).toBe(true);
		expect(result.value).toBe(true);
		const product = contract.getProduct(0);
		expect(product?.status).toBe("completed");
	});

	it("rejects invalid status", () => {
		contract.setAuthorityContract("ST2TEST");
		const hash = new Uint8Array([1, 2, 3]);
		contract.registerProduct(
			hash,
			"FarmA",
			["organic"],
			"harvested",
			"Batch 001"
		);
		const result = contract.updateStatus(0, "invalid");
		expect(result.ok).toBe(false);
		expect(result.value).toBe(false);
	});

	it("gets product by hash", () => {
		contract.setAuthorityContract("ST2TEST");
		const hash = new Uint8Array([1, 2, 3]);
		contract.registerProduct(
			hash,
			"FarmA",
			["organic"],
			"harvested",
			"Batch 001"
		);
		const result = contract.getProductByHash(hash);
		expect(result.ok).toBe(true);
		expect(result.value?.origin).toBe("FarmA");
	});

	it("returns correct product count", () => {
		contract.setAuthorityContract("ST2TEST");
		contract.registerProduct(
			new Uint8Array([1, 2, 3]),
			"FarmA",
			["organic"],
			"harvested",
			"Batch 001"
		);
		contract.registerProduct(
			new Uint8Array([4, 5, 6]),
			"FarmB",
			["fair-trade"],
			"processed",
			"Batch 002"
		);
		const result = contract.getProductCount();
		expect(result.ok).toBe(true);
		expect(result.value).toBe(2);
	});

	it("rejects invalid material hash", () => {
		contract.setAuthorityContract("ST2TEST");
		const result = contract.registerProduct(
			new Uint8Array([]),
			"FarmA",
			["organic"],
			"harvested",
			"Batch 001"
		);
		expect(result.ok).toBe(false);
		expect(result.value).toBe(102);
	});

	it("rejects max transformations exceeded", () => {
		contract.setAuthorityContract("ST2TEST");
		const hash = new Uint8Array([1, 2, 3]);
		contract.registerProduct(
			hash,
			"FarmA",
			["organic"],
			"harvested",
			"Batch 001"
		);
		for (let i = 0; i < 19; i++) {
			contract.addTransformation(0, `stage-${i}`, `Meta ${i}`);
		}
		const result = contract.addTransformation(0, "final", "Batch Final");
		expect(result.ok).toBe(false);
		expect(result.value).toBe(false);
	});

	it("sets authority contract successfully", () => {
		const result = contract.setAuthorityContract("ST2TEST");
		expect(result.ok).toBe(true);
		expect(result.value).toBe(true);
		expect(contract.state.authorityContract).toBe("ST2TEST");
	});

	it("rejects invalid authority contract", () => {
		const result = contract.setAuthorityContract(
			"SP000000000000000000002Q6VF78"
		);
		expect(result.ok).toBe(false);
		expect(result.value).toBe(false);
	});
});
