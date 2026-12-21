# Meter data benchmark

Can a generated utility report preserve one microwatt after cancellation, and distinguish a stopped meter from missing data?

```sh
skilldelta init meters --preset meter-data
cd meters
skilldelta tasks
skilldelta run --dry-run --model demo --endpoint https://example.com/v1/chat/completions
```

The dry run plans 12 requests with the default three trials and two conditions. It makes no model calls.

| Synthetic task | Check | Deliberate defect caught |
| --- | --- | --- |
| power-sum | Signed W, kW and MW readings summed exactly | Converting the final integer through Number loses the last digit |
| meter-windows | Left-held power with gaps and unknown readings | Treating zero as missing understates coverage |

The suite specifies these conventions for the exercises. Adapt them to your own meter contract. Repository tests run each verifier against a reference, starter and faulty implementation. The controls test verifier behavior and supply no evidence about model performance.
