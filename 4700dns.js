let ttlGiven = null;
let originName = null;
function getParamsHelper(params) {
    const port = null;
    const ipRoot = null;
    const givenZoneFile = null;

    if(params[0] == '--port') {
        port = params[1];
    }
    else {
        port = 0;
    }

    givenZoneFile = params[params.length - 1];
    ipRoot = params[params.length - 2];
    
    return { port, ipRoot, givenZoneFile };
}

function soaHelper(soaExtract) {
    const name = soaExtract.name;
    const mname = soaExtract.mname;
    const rname = soaExtract.rname;
    const minimum = Number(soaExtract.minimum);
    const serial = Number(soaExtract.serial);
    const retry = Number(soaExtract.retry);
    const refresh = Number(soaExtract.refresh);
    const expire = Number(soaExtract.expire);

    const soaObject = {
        name: name,
        type: "SOA",
        ttl: ttlGiven,
        data: 
        {
            mname: mname,
            rname: rname,
            serial: serial,
            retry: retry,
            refresh: refresh,
            expire: expire,
            minimum: minimum
        }
    }
    return soaObject;
}

function nsHelper(nsExtract) {
    let resultList = [];
    for(const eachNS in nsExtract) {
        let name = eachNS.name;
        if(name == "@") {
            name = originName;
        }
        const NSObject = {
            name: name,
            type: "NS",
            ttl: ttlGiven,
            data: eachNS.host
        }
        resultList.push(NSObject);
    }
    return resultList;
}



async function processZoneFile(givenZoneFile) {
    const zfHelper = await import("dns-zonefile");
    const processedZF = zfHelper.parse(fs.readFileSync(givenZoneFile, "utf8"));

    const originExtract = processedZF["$origin"];
    ttlGiven = Number(processedZF["$ttl"]);
    const soaExtract = processedZF["soa"];

    const processedSoa = soaHelper(soaExtract);
    originName = processedSoa.name;

    const processedNS = nsHelper(processedZF["ns"]);

    const processedA = aHelper(processedZF["a"]);
    const processedCName = cnameHelper(processedZF["cname"]);
    const processedTxt = txtHelper(processedZF["txt"]);
}


async function main() {

    const params = process.argv.slice(2);
    const { port, ipRoot, givenZoneFile } = getParamsHelper(params);

    await processZoneFile(givenZoneFile);
}

main();
